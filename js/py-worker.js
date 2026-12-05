/* Pyodide runtime in a Web Worker: runs Python cells off the UI thread.
 *
 * Messages in : {cmd:"init", files:{name: text}} | {cmd:"run", id, code} | {cmd:"write", path, text}
 * Messages out: {type:"status", text} | {type:"ready", info} | {type:"stdout"|"stderr", id, text}
 *               {type:"done", id, figs:[base64 png], files:[{path, text}], result, error}
 */
const PYODIDE_VERSION = "0.27.7";
const PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

let pyodide = null;
let currentId = null;

const SETUP = `
import sys, os, io, base64
sys.path.insert(0, "/home/pyodide")
os.chdir("/home/pyodide")
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

_FIGS = []

def _capture_figs():
    for num in plt.get_fignums():
        fig = plt.figure(num)
        buf = io.BytesIO()
        fig.savefig(buf, format="png", dpi=110, bbox_inches="tight")
        _FIGS.append(base64.b64encode(buf.getvalue()).decode("ascii"))
    plt.close("all")

def _show(*args, **kwargs):
    _capture_figs()

plt.show = _show

def _take_figs():
    out = list(_FIGS)
    _FIGS.clear()
    return out

def _snapshot():
    snap = {}
    for root, dirs, files in os.walk("."):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d != "__pycache__"]
        for f in files:
            pth = os.path.join(root, f)
            try:
                snap[pth] = os.stat(pth).st_mtime_ns
            except OSError:
                pass
    return snap
`;

function post(msg) { self.postMessage(msg); }

async function init(files) {
  post({ type: "status", text: `Downloading Python (Pyodide ${PYODIDE_VERSION})…` });
  importScripts(PYODIDE_URL + "pyodide.js");
  pyodide = await loadPyodide({ indexURL: PYODIDE_URL });
  pyodide.setStdout({ batched: s => post({ type: "stdout", id: currentId, text: s + "\n" }) });
  pyodide.setStderr({ batched: s => post({ type: "stderr", id: currentId, text: s + "\n" }) });
  post({ type: "status", text: "Loading NumPy and Matplotlib…" });
  await pyodide.loadPackage(["numpy", "matplotlib"]);
  pyodide.runPython(SETUP);
  for (const [path, text] of Object.entries(files || {})) {
    pyodide.FS.writeFile("/home/pyodide/" + path, text);
  }
  const info = pyodide.runPython(
    "import numpy, matplotlib, sys; f'Python {sys.version.split()[0]} | NumPy {numpy.__version__} | Matplotlib {matplotlib.__version__}'"
  );
  post({ type: "ready", info });
}

async function run(id, code) {
  currentId = id;
  let error = null, result = null, figs = [], files = [];
  let before = null;
  try {
    before = pyodide.runPython("_snapshot()").toJs({ dict_converter: Object.fromEntries });
    await pyodide.loadPackagesFromImports(code, { messageCallback: () => {} });
    const r = await pyodide.runPythonAsync(code);
    if (r !== undefined && r !== null) {
      result = String(r);
      if (r && typeof r.destroy === "function") r.destroy();
    }
  } catch (e) {
    error = String(e && e.message ? e.message : e);
  }
  try {
    pyodide.runPython("_capture_figs()");
    const f = pyodide.runPython("_take_figs()");
    figs = f.toJs();
    f.destroy();
    const after = pyodide.runPython("_snapshot()").toJs({ dict_converter: Object.fromEntries });
    for (const [path, mtime] of Object.entries(after)) {
      if (!/\.(dat|txt|csv)$/i.test(path)) continue;
      if (before && before[path] === mtime) continue;
      const text = pyodide.FS.readFile("/home/pyodide/" + path.replace(/^\.\//, ""), { encoding: "utf8" });
      files.push({ path: path.replace(/^\.\//, ""), text });
    }
  } catch (e) {
    if (!error) error = String(e && e.message ? e.message : e);
  }
  post({ type: "done", id, figs, files, result, error });
  currentId = null;
}

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.cmd === "init") await init(m.files);
    else if (m.cmd === "run") await run(m.id, m.code);
    else if (m.cmd === "write") pyodide.FS.writeFile("/home/pyodide/" + m.path, m.text);
  } catch (e) {
    post({ type: "fatal", text: String(e && e.message ? e.message : e) });
  }
};
