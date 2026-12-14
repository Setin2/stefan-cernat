import { createFruitRush, createFruitRushButton } from "../../src/scenes/world/fruitRush";
import { createMinigameTest } from "../helpers/minigame";

/** Where the fruit lands (see FIELD in fruitRush.ts). */
const FIELD = { x: -118, z: 14 };

async function setup() {
    const test = createMinigameTest();
    const button = createFruitRushButton(test.scene);
    test.tank.position.set(FIELD.x, 5.6, FIELD.z);
    await createFruitRush(test.context, button);
    const fruitInFlight = () => test.scene.meshes.filter((mesh) => /^fruit-rush-(apple|orange|pear|golden)-\d+$/.test(mesh.name)).length;
    return { ...test, shoot: () => button.onHit.notifyObservers(), fruitInFlight };
}

describe("Fruit Rush", () => {
    beforeEach(() => window.localStorage.clear());
    afterEach(() => jest.restoreAllMocks());

    it("leaves no loose fruit parts in the world, only the finished fruit templates", async () => {
        // Regression: the orange's unused stem was left standing on its own at the world origin.
        const { scene } = await setup();
        const parts = scene.meshes.filter((mesh) => /^fruit-rush-.+-(body|neck|stem|leaf)$/.test(mesh.name));
        expect(parts.map((mesh) => mesh.name)).toEqual([]);
    });

    it("starts throwing fruit when PLAY is shot", async () => {
        const { shoot, advance, fruitInFlight, soundsPlayed } = await setup();
        advance(2);
        expect(fruitInFlight()).toBe(0);
        shoot();
        expect(soundsPlayed()).toEqual(["start"]);
        advance(3);
        expect(fruitInFlight()).toBeGreaterThan(0);
    });

    it("collects fruit the tank drives into, and saves the score when time is up", async () => {
        const { shoot, advance, sounds, soundsPlayed, fruitInFlight } = await setup();
        shoot();
        advance(41);
        // Parked in the middle of the field, it catches whatever lands close by.
        expect(sounds.pickup).toHaveBeenCalled();
        expect(soundsPlayed()).toContain("end");
        expect(Number(window.localStorage.getItem("fruit-rush-best"))).toBeGreaterThan(0);
        // Leftover fruit is cleared away.
        expect(fruitInFlight()).toBe(0);
    });

    it("lets fruit nobody collects spoil away", async () => {
        const { scene, shoot, advance, tank, sounds, fruitInFlight } = await setup();
        // Every fruit has its own name, so the names seen add up to how many were thrown.
        const seen = new Set<string>();
        const look = () => scene.meshes.forEach((mesh) => {
            if (/^fruit-rush-(apple|orange|pear|golden)-\d+$/.test(mesh.name)) {
                seen.add(mesh.name);
            }
        });
        // Just outside the field: close enough to keep playing, too far to catch anything.
        tank.position.x = FIELD.x + 30;
        shoot();
        for (let i = 0; i < 40; i++) {
            advance(0.5);
            look();
        }
        const thrown = seen.size;
        expect(sounds.pickup).not.toHaveBeenCalled();
        expect(thrown).toBeGreaterThan(25);
        // Each lasts about 7 s once down, so most of what was thrown is gone again.
        expect(fruitInFlight()).toBeLessThan(thrown / 2);
        expect(fruitInFlight()).toBeGreaterThan(0);
    });

    it("calls the round off when the tank drives away", async () => {
        const { shoot, advance, tank, soundsPlayed, fruitInFlight } = await setup();
        shoot();
        advance(3);
        tank.position.x = FIELD.x + 200;
        advance(3);
        expect(fruitInFlight()).toBe(0);
        expect(soundsPlayed()).not.toContain("end");
        expect(window.localStorage.getItem("fruit-rush-best")).toBeNull();
    });
});
