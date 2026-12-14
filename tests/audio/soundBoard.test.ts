import * as BABYLON from "@babylonjs/core";

import { SoundBoard } from "../../src/scenes/audio/soundBoard";
import { createTestScene } from "../helpers/scene";

/** Just enough of a Web Audio context for SoundBoard to set itself up (jsdom has none). */
class FakeAudioContext {
    public state: AudioContextState = "running";
    public readonly sampleRate = 100;
    public readonly currentTime = 0;
    public readonly destination = {};
    public readonly suspend = jest.fn(async () => {
        this.state = "suspended";
    });
    public readonly resume = jest.fn(async () => {
        this.state = "running";
    });
    public addEventListener = jest.fn();
    public createGain = () => fakeNode();
    public createDynamicsCompressor = () => fakeNode();
    public createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
}

function fakeParam() {
    return { value: 0, setTargetAtTime: jest.fn() };
}

function fakeNode() {
    return {
        connect: jest.fn(),
        disconnect: jest.fn(),
        gain: fakeParam(),
        threshold: fakeParam(),
        knee: fakeParam(),
        ratio: fakeParam(),
        attack: fakeParam(),
        release: fakeParam(),
    };
}

function setTabHidden(hidden: boolean): void {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event("visibilitychange"));
}

describe("SoundBoard", () => {
    let contexts: FakeAudioContext[];
    let scene: BABYLON.Scene;

    beforeEach(() => {
        contexts = [];
        (window as unknown as { AudioContext: unknown }).AudioContext = class extends FakeAudioContext {
            public constructor() {
                super();
                contexts.push(this);
            }
        };
        scene = createTestScene().scene;
        const tank = BABYLON.MeshBuilder.CreateBox("tank_holder", { size: 2 }, scene);
        const camera = new BABYLON.FreeCamera("camera", new BABYLON.Vector3(0, 5, -10), scene);
        new SoundBoard(scene, tank, camera);
    });

    afterEach(() => {
        scene.dispose();
        setTabHidden(false);
        delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    });

    it("pauses all sound while the tab is hidden, and carries on when it's back", () => {
        // Regression: the game stops while the tab is hidden, so the engine hum kept playing at
        // whatever volume it had when the player switched tabs.
        window.dispatchEvent(new Event("keydown"));
        const [context] = contexts;
        setTabHidden(true);
        expect(context.suspend).toHaveBeenCalled();
        setTabHidden(false);
        expect(context.resume).toHaveBeenCalled();
    });

    it("doesn't start sound on its own when the tab comes back before audio was ever allowed", () => {
        window.dispatchEvent(new Event("keydown"));
        const [context] = contexts;
        context.state = "suspended";
        setTabHidden(true);
        setTabHidden(false);
        expect(context.suspend).not.toHaveBeenCalled();
        expect(context.resume).not.toHaveBeenCalled();
    });
});
