import * as BABYLON from "../babylon";

import { clamp, getYaw } from "../core/math";
import type { TankContext } from "./context";
import { createEngineSound } from "../audio/engineSound";
import { createGroundContact } from "./groundContact";

/**
 * Driving with W/A/S/D or the touch controls, riding the ramps, and the camera following the tank.
 */
export function initializeTankMovement(_this: TankContext, rotationSpeed: number): void {
    const inputMap: Record<string, boolean> = {};
    const engine = _this.scene.getEngine();
    const forwardDirection = BABYLON.Vector3.Zero();
    const zeroVector = BABYLON.Vector3.Zero();
    const tankVelocity = BABYLON.Vector3.Zero();
    const cameraTargetPosition = BABYLON.Vector3.Zero();
    const cameraFocusPoint = BABYLON.Vector3.Zero();
    const nextPosition = BABYLON.Vector3.Zero();
    const uprightRotation = BABYLON.Quaternion.Identity();
    const previousTankPosition = _this.tank.position.clone();
    const translationDelta = BABYLON.Vector3.Zero();
    const baseTankY = _this.tank.position.y;
    // Tree trunks are static, so their collision footprint is computed once instead of every frame.
    const treeColliders = _this.scene.meshes
        .filter((mesh) => mesh.name.startsWith("tree-trunk"))
        .map((trunk) => {
            const radius = getHorizontalRadius(trunk);
            return { x: trunk.absolutePosition.x, z: trunk.absolutePosition.z, radius };
        });
    const maxDeltaSeconds = 0.1;
    const maxForwardSpeed = 38;
    const maxReverseSpeed = 20;
    const acceleration = 48;
    const deceleration = 44;
    const maxTurnSpeed = rotationSpeed * 60;
    const turnAcceleration = 12;
    const cameraFollowSharpness = 6;
    const tankCollisionRadius = getHorizontalRadius(_this.tank) * 0.55;
    // Ramps, platforms and the tank's tilt (see groundContact.ts).
    const groundContact = createGroundContact(_this.tank, _this.scene.getTransformNodeByName("toy-tank-root"), (fallSpeed) => {
        _this.sounds.land(fallSpeed);
    });
    const engineSound = createEngineSound(_this.sounds);
    let currentTurnSpeed = 0;
    let currentMoveSpeed = 0;

    _this.camera.lockedTarget = null;
    _this.tank.computeWorldMatrix(true);
    cameraFocusPoint.copyFrom(_this.tank.getBoundingInfo().boundingBox.centerWorld);
    _this.camera.setTarget(cameraFocusPoint);
    cameraTargetPosition.copyFrom(_this.camera.position);

    // The camera only follows the tank: none of its own controls (arrow keys, mouse drag, touch
    // swipe, gamepad), which would turn it away from the view everything else is set up for.
    _this.camera.inputs.clear();

    // Handle key down and key up events to update inputMap
    const handleKeyEvent = (evt: BABYLON.ActionEvent) => {
        inputMap[evt.sourceEvent.key.toLowerCase()] = evt.sourceEvent.type === "keydown";
    };

    // Key-up events are lost when the window loses focus, so release every key on blur.
    const releaseAllKeys = () => {
        for (const key in inputMap) {
            inputMap[key] = false;
        }
    };
    window.addEventListener("blur", releaseAllKeys);
    _this.scene.onDisposeObservable.addOnce(() => window.removeEventListener("blur", releaseAllKeys));

    _this.scene.actionManager = new BABYLON.ActionManager(_this.scene);
    _this.scene.actionManager.registerAction(new BABYLON.ExecuteCodeAction(BABYLON.ActionManager.OnKeyDownTrigger, handleKeyEvent));
    _this.scene.actionManager.registerAction(new BABYLON.ExecuteCodeAction(BABYLON.ActionManager.OnKeyUpTrigger, handleKeyEvent));

    // These stops don't go through the physics engine, so they play their bump sound here (at
    // the front, or back when reversing, of the tank).
    const bumpPosition = BABYLON.Vector3.Zero();
    const bump = (material: "trunk" | "ramp") => {
        forwardDirection.scaleToRef(Math.sign(currentMoveSpeed) * 7, bumpPosition).addInPlace(_this.tank.position);
        _this.sounds.impact("tank", material, Math.abs(currentMoveSpeed), bumpPosition);
    };

    const applyMovement = (mesh: BABYLON.AbstractMesh, moveInput: number, deltaSeconds: number): number => {
        const physicsImpostor = mesh.physicsImpostor;
        if (!physicsImpostor) {
            return 0;
        }

        // Keys give full speed; the touch joystick anything in between.
        const desiredSpeed = moveInput > 0 ? moveInput * maxForwardSpeed : moveInput * maxReverseSpeed;
        const speedDelta = (moveInput === 0 ? deceleration : acceleration) * deltaSeconds;
        currentMoveSpeed = moveToward(currentMoveSpeed, desiredSpeed, speedDelta);

        const yaw = getYaw(mesh);
        forwardDirection.set(Math.sin(yaw), 0, Math.cos(yaw));
        forwardDirection.normalize();

        // Trees are checked against where the tank will be after this step, so it stops cleanly
        // before a trunk instead of grinding against it.
        nextPosition.copyFrom(mesh.position);
        nextPosition.y = baseTankY;
        nextPosition.addInPlace(forwardDirection.scale(currentMoveSpeed * deltaSeconds));
        if (collidesWithTree(nextPosition)) {
            bump("trunk");
            currentMoveSpeed = 0;
        }
        // The back of a ramp or a platform's side is a wall: stop instead of driving into it.
        if (currentMoveSpeed !== 0 && groundContact.isBlocked(nextPosition.x, nextPosition.z, yaw, currentMoveSpeed > 0 ? 1 : -1)) {
            bump("ramp");
            currentMoveSpeed = 0;
        }

        // The tank is moved by the physics engine using this velocity (rather than by setting its
        // position directly), so the engine knows how fast it is going: bricks and other loose
        // objects get knocked away with real momentum, and static objects still block it.
        forwardDirection.scaleToRef(currentMoveSpeed, tankVelocity);
        physicsImpostor.setLinearVelocity(tankVelocity);
        physicsImpostor.setAngularVelocity(zeroVector);

        return currentMoveSpeed;
    };

    // Runs once per frame, right before the physics step, so the velocity set here is what the
    // physics engine uses to move the tank this frame.
    const tankControllerObserver = _this.scene.onBeforePhysicsObservable.add(() => {
        // Clamp so a long pause (hidden tab, stalled frame) can't teleport the tank through obstacles.
        // Babylon clamps the physics step to the same 0.1s.
        const deltaSeconds = Math.min(engine.getDeltaTime() / 1000, maxDeltaSeconds);
        const moveInput = clamp((inputMap["w"] ? 1 : 0) - (inputMap["s"] ? 1 : 0) + _this.input.move, -1, 1);
        const turnInput = clamp((inputMap["d"] ? 1 : 0) - (inputMap["a"] ? 1 : 0) + _this.input.turn, -1, 1);
        applyMovement(_this.tank, moveInput, deltaSeconds);

        const desiredTurnSpeed = turnInput * maxTurnSpeed;
        currentTurnSpeed = moveToward(currentTurnSpeed, desiredTurnSpeed, turnAcceleration * deltaSeconds);
        if (currentTurnSpeed !== 0) {
            _this.tank.rotate(BABYLON.Axis.Y, currentTurnSpeed * deltaSeconds, BABYLON.Space.WORLD);
        }

        groundContact.update(deltaSeconds, getYaw(_this.tank), currentMoveSpeed);
        engineSound.update(currentMoveSpeed, currentTurnSpeed, groundContact.isAirborne());

        const rotationQuaternion = _this.tank.rotationQuaternion;
        if (rotationQuaternion) {
            BABYLON.Quaternion.RotationYawPitchRollToRef(getYaw(_this.tank), 0, 0, uprightRotation);
            rotationQuaternion.copyFrom(uprightRotation);
        } else {
            _this.tank.rotation.x = 0;
            _this.tank.rotation.z = 0;
        }
    });

    // Runs after the physics step has moved the tank this frame.
    _this.scene.registerBeforeRender(() => {
        const deltaSeconds = Math.min(engine.getDeltaTime() / 1000, maxDeltaSeconds);

        _this.tank.position.subtractToRef(previousTankPosition, translationDelta);
        translationDelta.y = 0;
        cameraTargetPosition.addInPlace(translationDelta);

        BABYLON.Vector3.LerpToRef(
            _this.camera.position,
            cameraTargetPosition,
            Math.min(1, cameraFollowSharpness * deltaSeconds),
            _this.camera.position,
        );

        previousTankPosition.copyFrom(_this.tank.position);
    });

    _this.scene.onDisposeObservable.addOnce(() => {
        _this.scene.onBeforePhysicsObservable.remove(tankControllerObserver);
    });

    function moveToward(current: number, target: number, maxDelta: number): number {
        if (Math.abs(target - current) <= maxDelta) {
            return target;
        }

        return current + Math.sign(target - current) * maxDelta;
    }

    function getHorizontalRadius(mesh: BABYLON.AbstractMesh): number {
        mesh.computeWorldMatrix(true);
        const extent = mesh.getBoundingInfo().boundingBox.extendSizeWorld;
        return Math.max(extent.x, extent.z);
    }

    function collidesWithTree(position: BABYLON.Vector3): boolean {
        for (const tree of treeColliders) {
            const dx = position.x - tree.x;
            const dz = position.z - tree.z;
            const minimumDistance = tankCollisionRadius + tree.radius;

            if ((dx * dx) + (dz * dz) < minimumDistance * minimumDistance) {
                return true;
            }
        }

        return false;
    }
}
