import * as BABYLON from "@babylonjs/core";

import { warmUpShaders } from "../../src/scenes/core/warmUp";
import { createTestScene } from "../helpers/scene";

/** A scene with a shadow-casting light and three kinds of mesh, each drawn differently. */
function setup() {
    const { scene, engine } = createTestScene();
    // The NullEngine says it can't draw instances; every browser the game runs in can.
    engine.getCaps().instancedArrays = true;
    const light = new BABYLON.DirectionalLight("sun", new BABYLON.Vector3(-1, -2, -1), scene);
    new BABYLON.ShadowGenerator(256, light);
    const material = (name: string) => new BABYLON.StandardMaterial(name, scene);

    const single = BABYLON.MeshBuilder.CreateBox("single", { size: 1 }, scene);
    single.material = material("single-material");
    // A hidden template whose instances are drawn (like the bricks and tree puffs).
    const template = BABYLON.MeshBuilder.CreateBox("template", { size: 1 }, scene);
    template.material = material("template-material");
    template.isVisible = false;
    template.createInstance("template-instance");
    // Many copies in one draw call (like the pebbles and flowers).
    const thin = BABYLON.MeshBuilder.CreateBox("thin", { size: 1 }, scene);
    thin.material = material("thin-material");
    thin.thinInstanceAdd([BABYLON.Matrix.Translation(1, 0, 0), BABYLON.Matrix.Translation(2, 0, 0)], true);
    return { scene };
}

describe("warmUpShaders", () => {
    afterEach(() => jest.restoreAllMocks());

    it("compiles each mesh's shader the way it will be drawn: instanced for instances and thin instances", async () => {
        // Regression: meshes with only thin instances got the non-instanced shader compiled, so
        // the one actually used still compiled (and stuttered) the first time they came into view.
        const { scene } = setup();
        const compiled: Record<string, boolean> = {};
        jest.spyOn(BABYLON.Material.prototype, "forceCompilationAsync").mockImplementation(async (mesh, options) => {
            compiled[mesh.name] = !!options?.useInstances;
        });
        jest.spyOn(BABYLON.ShadowGenerator.prototype, "forceCompilationAsync").mockResolvedValue(undefined);
        await warmUpShaders(scene);
        expect(compiled).toEqual({ single: false, template: true, thin: true });
    });

    it("compiles the shadow map's shaders instanced for meshes drawn with instances", async () => {
        // Regression: the shadow map's shaders were all compiled without instancing, though most
        // shadow casters (bricks, tree puffs, wheels) are drawn as instances.
        const { scene } = setup();
        jest.spyOn(BABYLON.Material.prototype, "forceCompilationAsync").mockResolvedValue(undefined);
        const passes: { meshes: string[]; useInstances: boolean }[] = [];
        jest.spyOn(BABYLON.ShadowGenerator.prototype, "forceCompilationAsync").mockImplementation(async function (this: BABYLON.ShadowGenerator, options) {
            const meshes = (this.getShadowMap()!.renderList ?? []).map((mesh) => mesh.name);
            passes.push({ meshes, useInstances: !!options?.useInstances });
        });
        const shadowMap = scene.lights[0].getShadowGenerator()!.getShadowMap()!;
        const renderList = shadowMap.renderList;

        await warmUpShaders(scene);

        expect(passes).toEqual([
            { meshes: ["single"], useInstances: false },
            { meshes: ["template", "thin"], useInstances: true },
        ]);
        // The shadow map's own list is left as it was.
        expect(shadowMap.renderList).toBe(renderList);
    });
});
