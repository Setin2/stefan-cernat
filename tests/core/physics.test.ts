import * as BABYLON from "@babylonjs/core";

import { createTankBody, enablePhysics, prepareLooseBodies } from "../../src/scenes/core/physics";
import { addGround, CANNON, createTestScene, getCannonWorld, runPhysics } from "../helpers/scene";

function createBrick(scene: BABYLON.Scene, x: number) {
    const brick = BABYLON.MeshBuilder.CreateBox(`brick-${x}`, { width: 4, height: 2, depth: 2 }, scene);
    brick.position.set(x, 0.5, 0);
    brick.physicsImpostor = new BABYLON.PhysicsImpostor(brick, BABYLON.PhysicsImpostor.BoxImpostor, { mass: 2, friction: 0.8, restitution: 0.1 }, scene);
    return brick;
}

describe("enablePhysics", () => {
    it("uses the game's gravity and lets resting bodies sleep", () => {
        const { scene } = createTestScene({ physics: true });
        enablePhysics(scene);
        expect(scene.getPhysicsEngine()?.gravity.y).toBe(-40);
        expect(getCannonWorld(scene).allowSleep).toBe(true);
    });

    it("splits long frames into sub-steps of at most 1/120 s", () => {
        const { scene } = createTestScene({ physics: true });
        const plugin = scene.getPhysicsEngine()!.getPhysicsPlugin() as unknown as { executeStep: (delta: number, impostors: unknown[]) => void };
        const inner = jest.fn();
        plugin.executeStep = inner;
        enablePhysics(scene);
        plugin.executeStep(1 / 30, []);
        expect(inner).toHaveBeenCalledTimes(4);
        for (const [delta] of inner.mock.calls) {
            expect(delta).toBeCloseTo(1 / 120);
        }
        inner.mockClear();
        plugin.executeStep(1 / 144, []);
        expect(inner).toHaveBeenCalledTimes(1);
    });

    it("gives the ground grippy, slightly bouncy material of its own", () => {
        const { scene } = createTestScene({ physics: true });
        const ground = addGround(scene);
        enablePhysics(scene);
        const material = (ground.physicsImpostor!.physicsBody as { material: { friction: number; restitution: number } }).material;
        expect(material.friction).toBe(0.9);
        expect(material.restitution).toBe(0.4);
    });

    it("lets a pushed brick slide to a stop instead of stopping dead (fixed friction)", () => {
        const { scene } = createTestScene({ physics: true });
        addGround(scene);
        enablePhysics(scene);
        const brick = createBrick(scene, 0);
        runPhysics(scene, 0.5);
        const start = brick.position.clone();
        brick.physicsImpostor!.setLinearVelocity(new BABYLON.Vector3(10, 0, 0));
        runPhysics(scene, 2);

        // Textbook Coulomb friction would slide it v^2 / (2 mu g), mu = 0.8 * 0.9 and g = 40.
        // cannon.js applies friction at each contact point (up to four for a box lying flat), so
        // it grips a few times harder; without the friction fix it stopped within one step.
        const textbook = (10 * 10) / (2 * 0.72 * 40);
        const slid = brick.position.x - start.x;
        expect(slid).toBeGreaterThan(0.3);
        expect(slid).toBeLessThan(textbook * 1.2);
        // It came to rest, still lying flat.
        expect(brick.physicsImpostor!.getLinearVelocity()!.length()).toBeLessThan(0.1);
        expect(brick.position.y).toBeCloseTo(start.y, 1);
    });
});

describe("createTankBody", () => {
    function setup() {
        const { scene } = createTestScene({ physics: true });
        addGround(scene);
        enablePhysics(scene);
        const tank = BABYLON.MeshBuilder.CreateBox("tank_holder", { size: 12 }, scene);
        tank.position.set(0, 5.6, 0);
        tank.rotationQuaternion = BABYLON.Quaternion.Identity();
        createTankBody(scene, tank);
        return { scene, tank, body: tank.physicsImpostor!.physicsBody as { shapes: { halfExtents: BABYLON.Vector3 }[]; shapeOffsets: BABYLON.Vector3[]; mass: number; allowSleep: boolean } };
    }

    it("is a heavy box around the hull that never falls asleep", () => {
        const { body } = setup();
        expect(body.mass).toBe(1000);
        expect(body.allowSleep).toBe(false);
        const hull = body.shapes[0].halfExtents;
        expect([hull.x, hull.y, hull.z]).toEqual([6.2, 4.65, 6.9]);
        expect(body.shapeOffsets[0].y).toBeCloseTo(-1.35);
    });

    it("has a second box along the gun barrel, so the barrel doesn't poke through things", () => {
        const { body } = setup();
        expect(body.shapes).toHaveLength(2);
        const barrel = body.shapes[1].halfExtents;
        expect([barrel.x, barrel.y, barrel.z]).toEqual([0.7, 0.7, 2.35]);
        expect(body.shapeOffsets[1].z).toBeCloseTo(8.85);
    });

    it("knocks a brick at barrel height that the hull doesn't reach", () => {
        const { scene, tank } = setup();
        // A brick on a thin post, at the height of the barrel's axis (0.9 above the holder's
        // centre). The tank drives 3 units forwards: the hull's front goes from z = 6.9 to 9.9,
        // the barrel's tip from 11.2 to 14.2.
        const post = BABYLON.MeshBuilder.CreateBox("post", { width: 0.4, height: 6.4, depth: 0.4 }, scene);
        post.position.set(0, 2.7, 13.3);
        post.physicsImpostor = new BABYLON.PhysicsImpostor(post, BABYLON.PhysicsImpostor.BoxImpostor, { mass: 0 }, scene);
        const brick = BABYLON.MeshBuilder.CreateBox("brick-target", { width: 2, height: 1, depth: 1 }, scene);
        brick.position.set(0, 6.4, 13);
        brick.physicsImpostor = new BABYLON.PhysicsImpostor(brick, BABYLON.PhysicsImpostor.BoxImpostor, { mass: 2 }, scene);

        const engine = scene.getPhysicsEngine() as unknown as { _step: (delta: number) => void };
        for (let i = 0; i < 18; i++) {
            // Like the game's movement: the velocity is set before every physics step.
            tank.physicsImpostor!.setLinearVelocity(new BABYLON.Vector3(0, 0, 10));
            engine._step(1 / 60);
        }
        expect(tank.position.z + 6.9).toBeLessThan(12.5);
        // The barrel knocked the brick off its post.
        expect(brick.position.z).toBeGreaterThan(13.5);
    });
});

describe("prepareLooseBodies", () => {
    function setup() {
        const { scene } = createTestScene({ physics: true });
        addGround(scene);
        enablePhysics(scene);
        const tank = BABYLON.MeshBuilder.CreateBox("tank_holder", { size: 12 }, scene);
        tank.position.set(100, 5.6, 100);
        createTankBody(scene, tank);
        const brick = createBrick(scene, 0);
        const listeners = () => {
            const all = (getCannonWorld(scene) as unknown as { _listeners: Record<string, unknown[]> })._listeners;
            return { pre: all.preStep.length, post: all.postStep.length };
        };
        /** Like Play.onInitialize, then the first frame (while the game is loading). */
        const prepare = () => {
            prepareLooseBodies(scene, tank);
            runPhysics(scene, 1 / 60);
        };
        return { scene, brick, listeners, prepare };
    }

    it("doesn't sync a sleeping body with its mesh", () => {
        // Regression: the skip was set on the impostor, but cannon.js kept calling the functions
        // Babylon had given it, so every sleeping brick was still synced on every step.
        const { scene, brick, prepare } = setup();
        prepare();
        const body = brick.physicsImpostor!.physicsBody as CANNON.Body;
        body.sleep();
        // A synced body would be moved to its mesh before the step (and the mesh back after it).
        brick.position.x = 30;
        runPhysics(scene, 3 / 60);
        expect(body.position.x).toBeCloseTo(0);
        expect(brick.position.x).toBe(30);
    });

    it("still syncs a body that is awake", () => {
        const { scene, brick, prepare } = setup();
        prepare();
        const body = brick.physicsImpostor!.physicsBody as CANNON.Body;
        body.wakeUp();
        body.velocity.set(10, 0, 0);
        runPhysics(scene, 6 / 60);
        expect(body.position.x).toBeGreaterThan(0.5);
        expect(brick.position.x).toBeCloseTo(body.position.x);
    });

    it("still puts a body that starts asleep where its mesh is, on the first step", () => {
        // Bricks are built in their wall's local space and start asleep; the first sync is what
        // moves their bodies into the world.
        const { brick, prepare } = setup();
        const body = brick.physicsImpostor!.physicsBody as CANNON.Body;
        body.sleep();
        brick.position.x = 30;
        prepare();
        expect(body.position.x).toBeCloseTo(30);
    });

    it("keeps the mesh with a sleeping body that something knocks awake mid-step", () => {
        // cannon.js wakes a body that's hit before it calls the game's sync for that step, so the
        // body is synced (and its mesh moved) in the same step it starts moving.
        const { scene, brick, prepare } = setup();
        prepare();
        const body = brick.physicsImpostor!.physicsBody as CANNON.Body;
        body.sleep();
        // A fast box heading straight for the sleeping brick.
        const ball = BABYLON.MeshBuilder.CreateBox("ball", { size: 1 }, scene);
        ball.position.set(-12, 0.5, 0);
        ball.physicsImpostor = new BABYLON.PhysicsImpostor(ball, BABYLON.PhysicsImpostor.BoxImpostor, { mass: 5, restitution: 0 }, scene);
        ball.physicsImpostor.setLinearVelocity(new BABYLON.Vector3(60, 0, 0));

        // After every sub-step (this listener runs after the game's), an awake body's mesh is
        // where the body is.
        let woke = false;
        const gaps: number[] = [];
        getCannonWorld(scene).addEventListener("postStep", () => {
            if (body.sleepState !== 2) {
                woke = true;
                gaps.push(Math.abs(brick.position.x - body.position.x));
            }
        });
        runPhysics(scene, 40 / 60);
        expect(woke).toBe(true);
        expect(Math.max(...gaps)).toBeLessThan(1e-4);
        expect(body.position.x).toBeGreaterThan(0.5);
    });

    it("leaves no step listeners behind when a body is removed", () => {
        const { brick, listeners, prepare } = setup();
        const before = listeners();
        prepare();
        expect(listeners()).toEqual(before);
        brick.physicsImpostor!.dispose();
        expect(listeners()).toEqual({ pre: before.pre - 1, post: before.post - 1 });
    });
});
