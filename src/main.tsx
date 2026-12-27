import { createRoot } from "react-dom/client";
import App from "./App";
import { fetchJSON, type Graph } from "./model";
import "./style.css";
import "./panels.css";
import "./graph.css";
import "./pages.css";
import "./radio.css";
import "./lab.css";
import "./replay.css";

const root = createRoot(document.getElementById("root")!);
fetchJSON<Graph>("/graph.json")
  .then((graph) => root.render(<App graph={graph} />))
  .catch(() => {
    root.render(
      <main className="boot-error">
        <h1>Mission data unavailable</h1>
        <p>Check that the Flightpath server is running.</p>
        <button className="button primary" onClick={() => location.reload()}>
          Retry
        </button>
      </main>,
    );
  });
