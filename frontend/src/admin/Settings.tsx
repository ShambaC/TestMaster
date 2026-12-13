import { useEffect, useState } from "react";
import type { AiModelsRequest, AiProvider, AiSettings, AiSettingsUpdate } from "@tm/shared";
import { api } from "../api/client.ts";
import { useApi } from "./useApi.ts";

const BASE_URLS = [
  ["OpenAI", "https://api.openai.com/v1"],
  ["OpenRouter", "https://openrouter.ai/api/v1"],
  ["Google Gemini", "https://generativelanguage.googleapis.com/v1beta/openai"],
  ["Groq", "https://api.groq.com/openai/v1"],
  ["Ollama (local)", "http://localhost:11434/v1"],
];

/** Model name field with a "Fetch available models" button that turns it into a list. Free text stays possible:
 * some providers have no model list. Remount (key) it when the provider or base URL changes. */
function ModelField({ value, onChange, req, placeholder }: { value: string; onChange: (v: string) => void; req: AiModelsRequest; placeholder?: string }) {
  const [models, setModels] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = async () => {
    setBusy(true); setErr("");
    try {
      const r = await api<{ models: string[] }>("/admin/ai/models", { method: "POST", body: req });
      if (r.models.length) setModels(r.models);
      else setErr("The provider returned no models; type the name instead.");
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return <>
    <label className="adm-field"><span>Model</span>
      {models ? (
        <select value={value} onChange={(e) => onChange(e.target.value)} required>
          {!value && <option value="">Choose a model ({models.length} available)</option>}
          {value && !models.includes(value) && <option value={value}>{value} (not in the list)</option>}
          {models.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      ) : <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} required />}
      <small>Used for all AI tasks: importing papers and generating papers from the web.</small></label>
    <div className="adm-row">
      <button type="button" className="adm-btn adm-sm" onClick={load} disabled={busy}>{busy ? "Fetching..." : "Fetch available models"}</button>
      {models && <button type="button" className="adm-btn adm-sm" onClick={() => setModels(null)}>Type a name instead</button>}
      {err && <span className="adm-err" role="alert">{err}</span>}
    </div>
  </>;
}

export default function Settings() {
  const { data, err, setErr, reload } = useApi<AiSettings>("/admin/settings");
  const [provider, setProvider] = useState<AiProvider>("anthropic");
  const [aKey, setAKey] = useState("");
  const [aModel, setAModel] = useState("");
  const [oKey, setOKey] = useState("");
  const [oModel, setOModel] = useState("");
  const [oBase, setOBase] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!data) return;
    setProvider(data.provider); setAModel(data.anthropic.model); setOModel(data.openai.model); setOBase(data.openai.baseUrl);
  }, [data]);

  const put = (body: AiSettingsUpdate, ok: string) =>
    api("/admin/settings", { method: "PUT", body }).then(() => { setAKey(""); setOKey(""); setErr(""); setMsg(ok); reload(); }).catch((e: Error) => { setMsg(""); setErr(e.message); });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    put({
      provider,
      anthropic: { model: aModel.trim(), ...(aKey ? { apiKey: aKey.trim() } : {}) },
      openai: { model: oModel.trim(), baseUrl: oBase.trim(), ...(oKey ? { apiKey: oKey.trim() } : {}) },
    }, "Saved.");
  };
  const keyStatus = (s?: { hasKey: boolean; keyPreview: string | null }) => (s?.hasKey ? <code>{s.keyPreview}</code> : <em>not set</em>);
  const removeKey = (p: AiProvider) => confirm("Remove the stored API key?") && put({ [p]: { apiKey: "" } }, "Key removed.");

  return (
    <>
      <h1>Settings</h1>
      {data && !data.encryptionReady && <p className="adm-err" role="alert">Server has no SECRETS_KEY set; API keys cannot be saved.</p>}
      <form className="adm-card adm-form" onSubmit={save}>
        <fieldset className="adm-field" style={{ border: 0, padding: 0, margin: 0 }}><legend style={{ fontWeight: "bold", fontSize: 12, color: "#3e4c59", marginBottom: 3 }}>AI provider used by AI Import</legend>
          <label className="adm-check"><input type="radio" name="provider" checked={provider === "anthropic"} onChange={() => setProvider("anthropic")} /> Anthropic Claude</label>
          <label className="adm-check"><input type="radio" name="provider" checked={provider === "openai"} onChange={() => setProvider("openai")} /> OpenAI-compatible</label>
        </fieldset>
        <p className="adm-hint">API keys are stored encrypted on the server and never shown again.</p>

        {provider === "anthropic" ? <>
          <p>Anthropic API key: {keyStatus(data?.anthropic)}</p>
          <label className="adm-field"><span>New API key</span>
            <input type="password" autoComplete="off" value={aKey} onChange={(e) => setAKey(e.target.value)} placeholder="sk-ant-..." />
            <small>Get a key at console.anthropic.com.</small></label>
          <ModelField key="anthropic" value={aModel} onChange={setAModel} placeholder="claude-opus-5-5"
            req={{ provider: "anthropic", ...(aKey.trim() ? { apiKey: aKey.trim() } : {}) }} />
        </> : <>
          <p>API key: {keyStatus(data?.openai)}</p>
          <label className="adm-field"><span>New API key</span>
            <input type="password" autoComplete="off" value={oKey} onChange={(e) => setOKey(e.target.value)} placeholder="sk-..." />
            <small>Not needed for local servers (Ollama, LM Studio).</small></label>
          <label className="adm-field"><span>Base URL</span>
            <input type="url" value={oBase} onChange={(e) => setOBase(e.target.value)} required /></label>
          <div className="adm-row">{BASE_URLS.map(([name, url]) => <button key={url} type="button" className="adm-btn adm-sm" onClick={() => setOBase(url)}>{name}</button>)}</div>
          <ModelField key={"openai " + oBase} value={oModel} onChange={setOModel} placeholder="e.g. gpt-5.2"
            req={{ provider: "openai", baseUrl: oBase.trim() || undefined, ...(oKey.trim() ? { apiKey: oKey.trim() } : {}) }} />
          <p className="adm-hint">Importing papers needs a model with images (vision) and tool calling. Generating from the web works with OpenAI search models and with any model on OpenRouter.</p>
        </>}

        {err && <p className="adm-err" role="alert">{err}</p>}{msg && <p className="adm-okmsg">{msg}</p>}
        <div className="adm-row">
          <button className="adm-btn adm-primary">Save</button>
          {data?.[provider].hasKey && <button type="button" className="adm-btn adm-danger" onClick={() => removeKey(provider)}>Remove key</button>}
        </div>
      </form>
    </>
  );
}
