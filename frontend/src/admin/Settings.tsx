import { useEffect, useState } from "react";
import type { AiSettings } from "@tm/shared";
import { api } from "../api/client.ts";
import { useApi } from "./useApi.ts";

export default function Settings() {
  const { data, err, setErr, reload } = useApi<AiSettings>("/admin/settings");
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => { if (data) setModel(data.model); }, [data]);

  const put = (body: object, ok: string) =>
    api("/admin/settings", { method: "PUT", body }).then(() => { setKey(""); setErr(""); setMsg(ok); reload(); }).catch((e: Error) => { setMsg(""); setErr(e.message); });

  return (
    <>
      <h1>Settings</h1>
      <form className="adm-card adm-form" onSubmit={(e) => { e.preventDefault(); put({ model, ...(key ? { apiKey: key } : {}) }, "Saved."); }}>
        <p>Anthropic API key: {data?.hasKey ? <code>{data.keyPreview}</code> : <em>not set</em>}</p>
        <label className="adm-field"><span>New API key</span>
          <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-..." />
          <small>Get a key at console.anthropic.com. It is stored in the database.</small></label>
        <label className="adm-field"><span>Model</span>
          <input list="adm-models" value={model} onChange={(e) => setModel(e.target.value)} />
          <datalist id="adm-models">{["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"].map((m) => <option key={m} value={m} />)}</datalist>
          <small>Model used by AI Import.</small></label>
        {err && <p className="adm-err" role="alert">{err}</p>}{msg && <p className="adm-okmsg">{msg}</p>}
        <div className="adm-row">
          <button className="adm-btn adm-primary">Save</button>
          {data?.hasKey && <button type="button" className="adm-btn adm-danger" onClick={() => confirm("Remove the stored API key?") && put({ apiKey: "" }, "Key removed.")}>Remove key</button>}
        </div>
      </form>
    </>
  );
}
