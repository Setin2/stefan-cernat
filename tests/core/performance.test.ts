import * as BABYLON from "@babylonjs/core";

import { optimizeScene } from "../../src/scenes/core/performance";
import { createTradingGame } from "../../src/scenes/world/tradingGame";
import { createWorkCorner, type WorkCorner } from "../../src/scenes/world/workCorner";
import { createMinigameTest } from "../helpers/minigame";
import { seededRandom } from "../helpers/random";
import { createTestScene } from "../helpers/scene";

/**
 * Everything about a material that Babylon stops sending to the GPU once the material counts as
 * frozen (see optimizeScene): its colours and its textures' offsets.
 */
function frozenState(material: BABYLON.Material): string {
    const values: unknown[] = [];
    const record = material as unknown as Record<string, unknown>;
    for (const key of ["albedoColor", "emissiveColor", "diffuseColor", "alpha"]) {
        const value = record[key];
        values.push(value instanceof BABYLON.Color3 ? value.asArray().map((v) => v.toFixed(4)) : value);
    }
    for (const texture of material.getActiveTextures()) {
        if (texture instanceof BABYLON.Texture) {
            values.push(texture.uOffset, texture.vOffset);
        }
    }
    return JSON.stringify(values);
}

describe("optimizeScene", () => {
    afterEach(() => jest.restoreAllMocks());

    it("checks materials only once, except those with a depth pre-pass or opted out", () => {
        const { scene } = createTestScene();
        const tank = BABYLON.MeshBuilder.CreateBox("tank_holder", { size: 12 }, scene);
        const plain = new BABYLON.StandardMaterial("plain", scene);
        const cloud = new BABYLON.StandardMaterial("cloud", scene);
        cloud.needDepthPrePass = true;
        const animated = new BABYLON.StandardMaterial("animated", scene);
        animated.metadata = { keepUnfrozen: true };
        optimizeScene(scene, tank);
        expect(plain.isFrozen).toBe(true);
        expect(cloud.isFrozen).toBe(false);
        expect(animated.isFrozen).toBe(false);
    });

    it("doesn't freeze any work-corner material that changes during a trading round", async () => {
        // Regression: in Babylon 9, checking a material once also freezes it, so the trading
        // game's core never showed its colour signals and the ticker never scrolled.
        // The market moves randomly: the same moves every run.
        jest.spyOn(Math, "random").mockImplementation(seededRandom(7));
        const test = createMinigameTest();
        const corner = createWorkCorner(test.scene) as WorkCorner;
        test.tank.position.set(corner.center.x, 5.6, corner.center.z);
        await createTradingGame(test.context, corner);
        optimizeScene(test.scene, test.tank);

        const before = new Map(test.scene.materials.map((material) => [material, frozenState(material)]));
        corner.buttons.buy.onHit.notifyObservers();
        // The market's own forecasts come and go; this one is sure to change the core's colour.
        corner.setSignal("up");
        test.advance(3);
        const changed = test.scene.materials.filter((material) => before.has(material) && before.get(material) !== frozenState(material));

        // The round really did animate the core and the ticker.
        expect(changed.map((material) => material.name)).toEqual(expect.arrayContaining(["work-core", "work-ticker-material"]));
        for (const material of changed) {
            expect({ name: material.name, frozen: material.isFrozen }).toEqual({ name: material.name, frozen: false });
        }
    });
});
