import * as BABYLON from "@babylonjs/core";

import { ControlOverlay } from "../../src/scenes/ui/controlsOverlay";
import { createTestScene } from "../helpers/scene";

describe("ControlOverlay", () => {
    let scene: BABYLON.Scene;

    beforeEach(() => {
        window.matchMedia = (() => ({ matches: false })) as unknown as typeof window.matchMedia;
        scene = createTestScene().scene;
        new BABYLON.FreeCamera("camera", new BABYLON.Vector3(0, 5, -10), scene);
    });

    afterEach(() => {
        scene.dispose();
        jest.useRealTimers();
    });

    async function show(): Promise<{ overlay: ControlOverlay; helpVisible: () => boolean }> {
        const overlay = new ControlOverlay(scene);
        await overlay.show();
        const helpVisible = () => !!(overlay as unknown as { panel: { isVisible: boolean } | null }).panel?.isVisible;
        return { overlay, helpVisible };
    }

    it("hides the help card 10 s after the game first appears, however long loading took", async () => {
        // Regression: the 10 s started when the card was built, behind the loading screen, so on a
        // slow machine (long shader warm-up) the card could hide before the player saw it.
        const { overlay, helpVisible } = await show();
        jest.useFakeTimers();
        // Still loading: nothing drawn yet.
        jest.advanceTimersByTime(15000);
        expect(helpVisible()).toBe(true);

        scene.render();
        jest.advanceTimersByTime(9000);
        expect(helpVisible()).toBe(true);
        jest.advanceTimersByTime(1500);
        expect(helpVisible()).toBe(false);
        overlay.dispose();
    });

    it("doesn't hide a card the player closed and opened again before the game appeared", async () => {
        const { overlay, helpVisible } = await show();
        jest.useFakeTimers();
        // H twice: closed, then open again (the player took over).
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "h" }));
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "h" }));
        scene.render();
        jest.advanceTimersByTime(20000);
        expect(helpVisible()).toBe(true);
        overlay.dispose();
    });
});
