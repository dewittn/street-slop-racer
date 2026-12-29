import text from "../config/text/app.json";
import { findRoot, reasonFor } from "./app/show-runner";
import { fill } from "./ui/dom";
import { SplashScreen } from "./ui/splash-screen";

const loading = import("./game");
loading.catch(() => undefined);

const splash = new SplashScreen(findRoot("splash-screen"), () => void openGame());

async function openGame(): Promise<void> {
  try {
    const { Game } = await loading;
    new Game().open();
    splash.hide();
  } catch (error) {
    splash.showProblem(fill(text.splash.failed, { reason: reasonFor(error) }));
  }
}
