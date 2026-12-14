import * as BABYLON from "@babylonjs/core";

import Play from "../src/scenes/play";
import { createTestScene } from "./helpers/scene";

// A toy tank build that fails partway, after its root and some pieces exist.
jest.mock("../src/scenes/tank/toyTank", () => ({
    ...jest.requireActual("../src/scenes/tank/toyTank"),
    createToyTank: (scene: BABYLON.Scene, holder: BABYLON.AbstractMesh) => {
        const core = jest.requireActual("@babylonjs/core") as typeof BABYLON;
        const root = new core.TransformNode("toy-tank-root", scene);
        root.parent = holder;
        core.MeshBuilder.CreateBox("toy-tank-lower-hull", { size: 1 }, scene).parent = root;
        throw new Error("Failed to build toy tank wheel");
    },
}));

describe("Play", () => {
    it("removes a half-built toy tank when building it fails", () => {
        // Regression: the cleanup used this.toyTank, which isn't set until the build finishes,
        // so the broken pieces stayed on the tank.
        const { scene } = createTestScene();
        const tank = BABYLON.MeshBuilder.CreateBox("tank_holder", { size: 12 }, scene);
        const play = Object.create(Play.prototype) as { scene: BABYLON.Scene; tank: BABYLON.AbstractMesh; createToyTankModel: () => void };
        play.scene = scene;
        play.tank = tank;
        const logged = jest.spyOn(console, "error").mockImplementation(() => undefined);

        play.createToyTankModel();

        expect(logged).toHaveBeenCalledWith("Toy tank creation failed", expect.any(Error));
        expect(scene.getTransformNodeByName("toy-tank-root")).toBeNull();
        expect(scene.getMeshByName("toy-tank-lower-hull")).toBeNull();
        expect(tank.getChildren()).toHaveLength(0);
        logged.mockRestore();
    });
});
