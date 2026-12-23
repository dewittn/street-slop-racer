import app from "../../config/text/app.json";
import text from "../../config/text/replay.json";
import { PhotoInput, type PhotoAction } from "../input/photo-input";
import { savePicture } from "../render/race/picture-file";
import type { RaceRenderer } from "../render/race/race-renderer";
import type { ReplayCamera } from "../render/race/replay-camera";
import type { FilmedPoint } from "../replay/film";
import { FreeCamera } from "../replay/free-camera";
import type { Sight } from "../replay/sight";
import { fill } from "../ui/dom";
import { PhotoPanel } from "../ui/replay/photo-panel";

type Options = {
  root: HTMLElement;
  renderer: RaceRenderer;
  camera: ReplayCamera;
  sight: Sight;
  centre: FilmedPoint;
  device: "keyboard" | "gamepad";
  onLeave: () => void;
};

export class PhotoMode {
  readonly #options: Options;
  readonly #free: FreeCamera;
  readonly #panel: PhotoPanel;
  readonly #input: PhotoInput;
  #isWanted = false;

  constructor(options: Options) {
    this.#options = options;
    this.#free = new FreeCamera(options.camera.pose, options.centre, options.sight);
    this.#panel = new PhotoPanel((action) => this.#act(action));
    this.#input = new PhotoInput(this.#panel.surface, options.device, (action) => this.#act(action));
    options.root.append(this.#panel.element);
  }

  frame(dt: number): void {
    const { camera, renderer } = this.#options;
    const move = this.#input.read(dt);
    this.#free.move(move);
    camera.point(this.#free.pose);
    renderer.frame(0, []);
    this.#panel.update(this.#input.device, Object.values(move).some(Boolean), dt);
    if (!this.#isWanted) return;
    this.#isWanted = false;
    void this.#save();
  }

  dispose(): void {
    this.#input.dispose();
    this.#panel.dispose();
  }

  #act(action: PhotoAction): void {
    if (action === "leave") this.#options.onLeave();
    else this.#isWanted = true;
  }

  async #save(): Promise<void> {
    const date = new Date().toLocaleString("sv").replaceAll(":", ".");
    try {
      await savePicture(this.#options.renderer.canvas, app.attribution, fill(text.photo.fileName, { date }));
      this.#panel.announce(text.photo.saved);
    } catch {
      this.#panel.announce(text.photo.failed);
    }
  }
}
