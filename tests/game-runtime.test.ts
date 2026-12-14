import { GameRuntime } from "../src/game-runtime";

// No WebGL here: the engine, the scene and the loading steps are stand-ins. These tests are about
// what GameRuntime does around them (focus, the render loop, cleaning up).
jest.mock("@babylonjs/core/Engines/engine", () => ({
    Engine: class {
        public getRenderingCanvas = () => globalThis.document.getElementById("renderCanvas");
        public runRenderLoop = jest.fn();
        public stopRenderLoop = jest.fn();
        public resize = jest.fn();
        public dispose = jest.fn();
    },
}));
jest.mock("@babylonjs/core/scene", () => ({
    Scene: class {
        public activeCamera = { attachControl: jest.fn() };
        public render = jest.fn();
        public dispose = jest.fn();
    },
}));
jest.mock("../src/engine-config", () => ({
    configureEngine: jest.fn(),
    hideDeprecatedRendererInfo: jest.fn(),
    avoidSizedFormatForImageUploads: jest.fn(),
    keepCanvasesOnCpuInFirefox: jest.fn(),
}));
jest.mock("../src/scenes/tools", () => ({ appendScene: jest.fn(async () => undefined) }));
jest.mock("../src/scenes/core/warmUp", () => ({ warmUpShaders: jest.fn(async () => undefined) }));

type Mocked = { engine: { runRenderLoop: jest.Mock; dispose: jest.Mock }; scene: { dispose: jest.Mock } };

/** The parts of index.html the runtime uses. */
const PAGE = `
    <canvas id="renderCanvas"></canvas>
    <div id="statusOverlay"><button id="plainButton" type="button">Skip the game: plain version</button></div>`;

async function start(): Promise<GameRuntime & Mocked> {
    const runtime = new GameRuntime() as unknown as GameRuntime & Mocked;
    for (let i = 0; i < 100 && runtime.engine.runRenderLoop.mock.calls.length === 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(runtime.engine.runRenderLoop).toHaveBeenCalled();
    return runtime;
}

function pageHide(persisted: boolean): void {
    const event = new Event("pagehide");
    Object.defineProperty(event, "persisted", { value: persisted });
    window.dispatchEvent(event);
}

describe("GameRuntime", () => {
    let runtime: (GameRuntime & Mocked) | null = null;

    beforeEach(() => {
        document.body.innerHTML = PAGE;
        // Babylon makes the canvas focusable (tabIndex) when it starts listening to it.
        document.getElementById("renderCanvas")!.tabIndex = 1;
        window.matchMedia = (() => ({ matches: false })) as unknown as typeof window.matchMedia;
    });

    afterEach(() => {
        // Clean up like a real unload, so the next test's runtime is the only one listening.
        pageHide(false);
        runtime = null;
    });

    it("focuses the canvas once the game is ready, so the keys work without clicking it first", async () => {
        // Regression: Babylon only hears keys on the canvas, which had no focus after loading,
        // so W/A/S/D and E did nothing until the player clicked the game.
        runtime = await start();
        expect(document.activeElement).toBe(document.getElementById("renderCanvas"));
    });

    it("leaves the focus where it is if the player moved it (the plain version)", async () => {
        const button = document.getElementById("plainButton")!;
        button.focus();
        runtime = await start();
        expect(document.activeElement).toBe(button);
    });

    it("keeps running when the page goes into the back/forward cache", async () => {
        // Regression: the game was disposed on every unload, so pressing Back to a cached page
        // showed a dead canvas.
        runtime = await start();
        pageHide(true);
        expect(runtime.engine.dispose).not.toHaveBeenCalled();
        expect(runtime.scene.dispose).not.toHaveBeenCalled();
    });

    it("cleans up when the page is thrown away", async () => {
        runtime = await start();
        pageHide(false);
        expect(runtime.scene.dispose).toHaveBeenCalled();
        expect(runtime.engine.dispose).toHaveBeenCalled();
    });
});
