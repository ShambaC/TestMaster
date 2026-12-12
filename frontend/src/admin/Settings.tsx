import { useEffect, useState } from "react";
import type { AiProvider, AiSettings, AiSettingsUpdate } from "@tm/shared";
import { api } from "../api/client.ts";
import { useApi } from "./useApi.ts";

const BASE_URLS = [
  ["OpenAI", "https://api.openai.com/v1"],
  ["OpenRouter", "https://openrouter.ai/api/v1"],
  ["Google Gemini", "https://generativelanguage.googleapis.com/v1beta/openai"],
  ["Groq", "https://api.groq.com/openai/v1"],
  ["Ollama (local)", "http://localhost:11434/v1"],
];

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
          <label className="adm-field"><span>Model</span>
            <input list="adm-models" value={aModel} onChange={(e) => setAModel(e.target.value)} required />
            <datalist id="adm-models">{["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"].map((m) => <option key={m} value={m} />)}</datalist></label>
        </> : <>
          <p>API key: {keyStatus(data?.openai)}</p>
          <label className="adm-field"><span>New API key</span>
            <input type="password" autoComplete="off" value={oKey} onChange={(e) => setOKey(e.target.value)} placeholder="sk-..." />
            <small>Not needed for local servers (Ollama, LM Studio).</small></label>
          <label className="adm-field"><span>Base URL</span>
            <input type="url" value={oBase} onChange={(e) => setOBase(e.target.value)} required /></label>
          <div className="adm-row">{BASE_URLS.map(([name, url]) => <button key={url} type="button" className="adm-btn adm-sm" onClick={() => setOBase(url)}>{name}</button>)}</div>
          <label className="adm-field"><span>Model</span>
            <input value={oModel} onChange={(e) => setOModel(e.target.value)} placeholder="e.g. gpt-5.2" required />
            <small>The model must support images (vision) and tool/function calling.</small></label>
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
