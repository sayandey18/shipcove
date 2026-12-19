/**
 * The coded visuals inside the Home page cards (feature tiles and the three
 * setup steps). WordPress stores only a visual key per card; the key picks a
 * component here. Each visual is decoration and is hidden from screen readers.
 */
import type { CSSProperties, ReactNode } from "react";
import { Icon, Logo } from "../icons";

function VisualProgress() {
  return (
    <div aria-hidden="true" className="scr" style={{ marginBottom: "-40px", borderBottomLeftRadius: "0", borderBottomRightRadius: "0" }}>
      <div style={{ borderRadius: "12px", overflow: "hidden" }}>
        <div
          style={{
            background: "#fff",
            border: "1px solid #e6e8ef",
            borderRadius: "14px",
            padding: "18px 18px 12px",
            color: "#0b1220",
            boxShadow: "0 30px 60px -30px rgba(16,24,40,.25)",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-end", gap: "14px" }}>
            <span style={{ fontSize: "40px", lineHeight: "1", fontWeight: "600", letterSpacing: "-.03em" }}>
              76<span style={{ color: "#667085", fontWeight: "400" }}>%</span>
            </span>
            <div style={{ display: "flex", flexDirection: "column", gap: "2px", paddingBottom: "2px" }}>
              <span style={{ fontSize: "10px", letterSpacing: ".06em", color: "#667085" }}>CURRENT STEP</span>
              <span style={{ fontSize: "13px", fontWeight: "600", color: "#4f46e5" }}>Back up production · 40%</span>
            </div>
            <span className="hide-m" style={{ marginLeft: "auto", fontSize: "11.5px", color: "#667085", paddingBottom: "2px" }}>
              8 of 11 steps
            </span>
          </div>
          <div style={{ height: "6px", borderRadius: "999px", background: "#eef0f3", margin: "14px 0 6px" }}>
            <div
              style={{ width: "76%", height: "6px", borderRadius: "999px", background: "linear-gradient(90deg, #6366f1, #4f46e5)" }}
            ></div>
          </div>
          <p style={{ margin: "10px 0 4px", fontSize: "10.5px", letterSpacing: ".06em", color: "#667085" }}>ON THIS COMPUTER</p>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "5px 8px", fontSize: "12.5px", fontWeight: "500" }}>
            <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
            <span>Export the Studio site</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "5px 8px", fontSize: "12.5px", fontWeight: "500" }}>
            <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
            <span>Build and check the package</span>
          </div>
          <p style={{ margin: "10px 0 4px", fontSize: "10.5px", letterSpacing: ".06em", color: "#667085" }}>TRANSFER</p>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "5px 8px", fontSize: "12.5px", fontWeight: "500" }}>
            <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
            <span>Upload to the server</span>
          </div>
          <p style={{ margin: "10px 0 4px", fontSize: "10.5px", letterSpacing: ".06em", color: "#667085" }}>ON THE SERVER</p>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "5px 8px", fontSize: "12.5px", fontWeight: "500" }}>
            <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
            <span>Server checks</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "5px 8px", fontSize: "12.5px", fontWeight: "500" }}>
            <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
            <span>Unpack files on the server</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "5px 8px", fontSize: "12.5px", fontWeight: "500" }}>
            <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
            <span>Import the database</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "5px 8px", fontSize: "12.5px", fontWeight: "500" }}>
            <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
            <span>Prepare tables and settings</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "5px 8px", fontSize: "12.5px", fontWeight: "500" }}>
            <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
            <span>Replace URLs</span>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              padding: "7px 8px",
              borderRadius: "8px",
              background: "#eef2ff",
              fontSize: "12.5px",
              fontWeight: "600",
              color: "#4338ca",
            }}
          >
            <span className="live" style={{ width: "12px", textAlign: "center" }}>
              ●
            </span>
            <span>Back up production</span>
            <span style={{ marginLeft: "auto" }}>40%</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "5px 8px", fontSize: "12.5px", color: "#98a2b3" }}>
            <span style={{ width: "12px", textAlign: "center" }}>○</span>
            <span>Switch production over</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "5px 8px", fontSize: "12.5px", color: "#98a2b3" }}>
            <span style={{ width: "12px", textAlign: "center" }}>○</span>
            <span>Clean up</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function VisualBackup() {
  return (
    <div aria-hidden="true" style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: "8px" }}>
      <div className="drow">
        <Icon name="db" size={16} color="#a5b4fc" />
        <span style={{ fontWeight: "500" }}>Backup</span>
        <span className="mono" style={{ marginLeft: "auto", fontSize: "11.5px", color: "#7d8494" }}>
          Dec 17
        </span>
      </div>
      <div className="drow">
        <Icon name="db" size={16} color="#a5b4fc" />
        <span style={{ fontWeight: "500" }}>Backup</span>
        <span className="mono" style={{ marginLeft: "auto", fontSize: "11.5px", color: "#7d8494" }}>
          Dec 16
        </span>
      </div>
      <div className="drow">
        <Icon name="db" size={16} color="#a5b4fc" />
        <span style={{ fontWeight: "500" }}>Backup</span>
        <span className="mono" style={{ marginLeft: "auto", fontSize: "11.5px", color: "#7d8494" }}>
          Dec 14
        </span>
      </div>
    </div>
  );
}

function VisualAccounts() {
  return (
    <div aria-hidden="true" style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: "8px" }}>
      <div className="drow">
        <span style={{ width: "26px", height: "26px", borderRadius: "50%", background: "linear-gradient(135deg,#a5b4fc,#6366f1)" }}></span>
        <span style={{ fontWeight: "500" }}>Live admin</span>
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: "6px", color: "#4ade80", fontSize: "12px" }}>
          <Icon name="lock" size={12} color="#4ade80" /> kept
        </span>
      </div>
      <div className="drow">
        <span style={{ width: "26px", height: "26px", borderRadius: "50%", background: "linear-gradient(135deg,#fde68a,#f59e0b)" }}></span>
        <span style={{ fontWeight: "500" }}>Shop manager</span>
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: "6px", color: "#4ade80", fontSize: "12px" }}>
          <Icon name="lock" size={12} color="#4ade80" /> kept
        </span>
      </div>
      <div className="drow">
        <span style={{ width: "26px", height: "26px", borderRadius: "50%", background: "linear-gradient(135deg,#bbf7d0,#22c55e)" }}></span>
        <span style={{ fontWeight: "500" }}>Customers</span>
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: "6px", color: "#4ade80", fontSize: "12px" }}>
          <Icon name="lock" size={12} color="#4ade80" /> kept
        </span>
      </div>
    </div>
  );
}

function VisualRollback() {
  return (
    <div aria-hidden="true" className="scr" style={{ marginTop: "auto" }}>
      <div style={{ borderRadius: "12px", overflow: "hidden" }}>
        <div
          style={{
            background: "#fff",
            border: "1px solid #e6e8ef",
            borderRadius: "14px",
            overflow: "hidden",
            color: "#0b1220",
            boxShadow: "0 30px 60px -30px rgba(16,24,40,.25)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "14px 16px", borderBottom: "1px solid #eef0f3" }}>
            <Logo size={22} />
            <b style={{ fontSize: "13.5px" }}>Shipcove Receiver</b>
            <span className="ok" style={{ marginLeft: "auto" }}>
              ✓ Ready to receive deployments
            </span>
          </div>
          <table className="t" style={{ fontSize: "12.5px", textAlign: "left" }}>
            <thead>
              <tr>
                <th scope="col" style={{ padding: "10px 14px", fontWeight: "500", color: "#667085", fontSize: "12px" }}>
                  Started
                </th>
                <th scope="col" style={{ padding: "10px 14px", fontWeight: "500", color: "#667085", fontSize: "12px" }}>
                  Type
                </th>
                <th scope="col" style={{ padding: "10px 14px", fontWeight: "500", color: "#667085", fontSize: "12px" }}>
                  Status
                </th>
                <th scope="col" className="hide-t" style={{ padding: "10px 14px", fontWeight: "500", color: "#667085", fontSize: "12px" }}>
                  Message
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3", whiteSpace: "nowrap" }}>Dec 17</td>
                <td style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3" }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "3px 8px",
                      borderRadius: "6px",
                      background: "#eef4ff",
                      color: "#3538cd",
                      fontSize: "12px",
                    }}
                  >
                    <Icon name="upload" size={12} /> Publish
                  </span>
                </td>
                <td style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3" }}>
                  <span className="ok">Completed</span>
                </td>
                <td className="hide-t" style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3", color: "#475467" }}>
                  Published 1,284 files and the database.
                </td>
              </tr>
              <tr>
                <td style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3", whiteSpace: "nowrap" }}>Dec 16</td>
                <td style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3" }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "3px 8px",
                      borderRadius: "6px",
                      background: "#f2f4f7",
                      color: "#475467",
                      fontSize: "12px",
                    }}
                  >
                    <Icon name="undo" size={12} /> Rollback
                  </span>
                </td>
                <td style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3" }}>
                  <span className="ok">Completed</span>
                </td>
                <td className="hide-t" style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3", color: "#475467" }}>
                  Rolled back to the backup from Dec 15.
                </td>
              </tr>
              <tr>
                <td style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3", whiteSpace: "nowrap" }}>Dec 14</td>
                <td style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3" }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "3px 8px",
                      borderRadius: "6px",
                      background: "#eef4ff",
                      color: "#3538cd",
                      fontSize: "12px",
                    }}
                  >
                    <Icon name="upload" size={12} /> Publish
                  </span>
                </td>
                <td style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3" }}>
                  <span className="ok">Completed</span>
                </td>
                <td className="hide-t" style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3", color: "#475467" }}>
                  Published 1,190 files and the database.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function VisualUrls() {
  return (
    <div
      aria-hidden="true"
      className="mono"
      style={{
        marginTop: "auto",
        borderRadius: "14px",
        background: "#06070b",
        boxShadow: "inset 0 0 0 1px rgba(255,255,255,.07)",
        padding: "18px",
        fontSize: "12.5px",
        lineHeight: "1.95",
        color: "#c7cbd6",
        overflow: "hidden",
      }}
    >
      <div style={{ color: "#6b7385" }}>wp_options › widget_text</div>
      <div style={{ background: "rgba(244,63,94,.12)", color: "#fda4af", padding: "0 8px", borderRadius: "6px", whiteSpace: "nowrap" }}>
        − s:21:"http://localhost:8881"
      </div>
      <div style={{ background: "rgba(34,197,94,.12)", color: "#86efac", padding: "0 8px", borderRadius: "6px", whiteSpace: "nowrap" }}>
        + s:19:"https://example.com"
      </div>
      <div style={{ color: "#6b7385", marginTop: "10px" }}>wp_posts › post_content</div>
      <div style={{ background: "rgba(244,63,94,.12)", color: "#fda4af", padding: "0 8px", borderRadius: "6px", whiteSpace: "nowrap" }}>
        − http://localhost:8881/menu
      </div>
      <div style={{ background: "rgba(34,197,94,.12)", color: "#86efac", padding: "0 8px", borderRadius: "6px", whiteSpace: "nowrap" }}>
        + https://example.com/menu
      </div>
      <div style={{ color: "#6b7385", marginTop: "10px" }}>Lengths fixed · no unserialize()</div>
    </div>
  );
}

function VisualSqlite() {
  return (
    <div
      aria-hidden="true"
      style={{ marginTop: "auto", display: "flex", alignItems: "center", justifyContent: "center", gap: "14px", padding: "6px 0" }}
    >
      <span
        style={{
          display: "inline-flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "8px",
          padding: "18px 20px",
          borderRadius: "14px",
          fontSize: "13px",
          fontWeight: "600",
          background: "rgba(255,255,255,.04)",
          boxShadow: "inset 0 0 0 1px rgba(255,255,255,.09)",
          color: "#c3c7d0",
        }}
      >
        <Icon name="db" size={22} color="#7d8494" />
        SQLite
      </span>
      <span style={{ display: "flex" }}>
        <Icon name="arrow" size={22} color="#818cf8" />
      </span>
      <span
        style={{
          display: "inline-flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "8px",
          padding: "18px 20px",
          borderRadius: "14px",
          fontSize: "13px",
          fontWeight: "600",
          background: "linear-gradient(180deg, rgba(99,102,241,.3), rgba(99,102,241,.08))",
          boxShadow: "inset 0 0 0 1px rgba(165,180,252,.4)",
          color: "#e0e7ff",
        }}
      >
        <Icon name="db" size={22} color="#a5b4fc" />
        MySQL
      </span>
    </div>
  );
}

function VisualResumable() {
  return (
    <div aria-hidden="true" style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", gap: "6px" }}>
        <span style={{ flex: "1", height: "36px", borderRadius: "7px", background: "linear-gradient(180deg,#818cf8,#4f46e5)" }}></span>
        <span style={{ flex: "1", height: "36px", borderRadius: "7px", background: "linear-gradient(180deg,#818cf8,#4f46e5)" }}></span>
        <span style={{ flex: "1", height: "36px", borderRadius: "7px", background: "linear-gradient(180deg,#818cf8,#4f46e5)" }}></span>
        <span style={{ flex: "1", height: "36px", borderRadius: "7px", background: "linear-gradient(180deg,#818cf8,#4f46e5)" }}></span>
        <span style={{ flex: "1", height: "36px", borderRadius: "7px", background: "linear-gradient(180deg,#818cf8,#4f46e5)" }}></span>
        <span style={{ flex: "1", height: "36px", borderRadius: "7px", background: "linear-gradient(180deg,#818cf8,#4f46e5)" }}></span>
        <span style={{ flex: "1", height: "36px", borderRadius: "7px", background: "linear-gradient(180deg,#818cf8,#4f46e5)" }}></span>
        <span
          style={{
            flex: "1",
            height: "36px",
            borderRadius: "7px",
            background:
              "repeating-linear-gradient(45deg,rgba(129,140,248,.5),rgba(129,140,248,.5) 4px,rgba(129,140,248,.15) 4px,rgba(129,140,248,.15) 8px)",
          }}
        ></span>
        <span style={{ flex: "1", height: "36px", borderRadius: "7px", background: "rgba(255,255,255,.06)" }}></span>
        <span style={{ flex: "1", height: "36px", borderRadius: "7px", background: "rgba(255,255,255,.06)" }}></span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "#7d8494" }}>
        <span className="mono">8 MiB per chunk</span>
        <span>Picks up where it stopped</span>
      </div>
    </div>
  );
}

function VisualHolding() {
  return (
    <div
      aria-hidden="true"
      style={{
        marginTop: "auto",
        borderRadius: "14px",
        boxShadow: "inset 0 0 0 1px rgba(255,255,255,.08)",
        overflow: "hidden",
        background: "rgba(255,255,255,.02)",
      }}
    >
      <div
        style={{ display: "flex", alignItems: "center", gap: "6px", padding: "9px 12px", borderBottom: "1px solid rgba(255,255,255,.07)" }}
      >
        <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#3a3f4b" }}></span>
        <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#3a3f4b" }}></span>
        <span
          style={{
            marginLeft: "6px",
            padding: "2px 10px",
            borderRadius: "6px",
            background: "rgba(255,255,255,.05)",
            fontSize: "11px",
            color: "#8f96a5",
          }}
        >
          example.com
        </span>
      </div>
      <div style={{ padding: "24px", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
        <span
          style={{
            width: "38px",
            height: "38px",
            borderRadius: "11px",
            background: "rgba(245,158,11,.14)",
            boxShadow: "inset 0 0 0 1px rgba(251,191,36,.3)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="pause" color="#fbbf24" />
        </span>
        <span style={{ width: "56%", height: "9px", borderRadius: "6px", background: "rgba(255,255,255,.1)" }}></span>
        <span style={{ width: "36%", height: "7px", borderRadius: "6px", background: "rgba(255,255,255,.06)" }}></span>
      </div>
    </div>
  );
}

function VisualSwap() {
  return (
    <div aria-hidden="true" style={{ marginTop: "auto", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
      <span className="dchip">Temporary tables</span>
      <Icon name="swap" color="#818cf8" />
      <span
        className="dchip"
        style={{ background: "rgba(99,102,241,.18)", boxShadow: "inset 0 0 0 1px rgba(165,180,252,.35)", color: "#e0e7ff" }}
      >
        Switched in
      </span>
      <Icon name="arrow" size={16} color="#6f7686" />
      <span
        className="dchip"
        style={{ background: "rgba(34,197,94,.1)", boxShadow: "inset 0 0 0 1px rgba(74,222,128,.3)", color: "#86efac" }}
      >
        Permalinks rebuilt
      </span>
    </div>
  );
}

function VisualReceiver() {
  return (
    <div aria-hidden="true" className="scr" style={{ marginTop: "auto" }}>
      <div style={{ borderRadius: "12px", overflow: "hidden", background: "#f6f7fb", color: "#0b1220" }}>
        <div
          style={{
            background: "#fff",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "8px",
            borderBottom: "1px solid #e6e8ef",
          }}
        >
          <Logo size={26} />
          <b style={{ fontSize: "14px" }}>Shipcove Receiver</b>
          <span className="ok">✓ Ready to receive deployments</span>
        </div>
        <div style={{ padding: "14px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
          <span style={{ fontSize: "12.5px", color: "#475467" }}>Access keys</span>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 12px",
              borderRadius: "8px",
              background: "#2271b1",
              color: "#fff",
              fontSize: "12px",
              fontWeight: "500",
            }}
          >
            <Icon name="plus" size={12} color="#fff" strokeWidth={2.4} /> Create access key
          </span>
        </div>
      </div>
    </div>
  );
}

function VisualConnect() {
  return (
    <div aria-hidden="true" className="scr" style={{ marginTop: "auto" }}>
      <div
        style={{
          borderRadius: "12px",
          background: "#fff",
          color: "#0b1220",
          padding: "16px",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        <span style={{ fontSize: "12px", fontWeight: "600" }}>Paste the connection string</span>
        <span
          className="mono"
          style={{
            display: "block",
            padding: "11px 12px",
            borderRadius: "10px",
            border: "1px solid #c7d2fe",
            boxShadow: "0 0 0 3px #eef2ff",
            fontSize: "12px",
            color: "#475467",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          shipcove1.••••••••••••••••••••••
        </span>
        <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
          <span className="ok" style={{ whiteSpace: "nowrap" }}>
            ● connected
          </span>
          <span style={{ fontSize: "12px", color: "#667085", whiteSpace: "nowrap" }}>Test passed</span>
        </span>
      </div>
    </div>
  );
}

function VisualPublish() {
  return (
    <div aria-hidden="true" className="scr" style={{ marginTop: "auto" }}>
      <div
        style={{
          borderRadius: "12px",
          background: "linear-gradient(160deg, #eef2ff, #fff)",
          color: "#0b1220",
          padding: "18px",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        <span
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "8px",
            height: "44px",
            borderRadius: "10px",
            background: "#4f46e5",
            color: "#fff",
            fontSize: "14px",
            fontWeight: "600",
            boxShadow: "0 12px 24px -12px rgba(79,70,229,.9)",
          }}
        >
          <Icon name="rocket" size={16} color="#fff" /> Publish to live site
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "#475467" }}>
          <Icon name="shield" size={14} color="#667085" /> Production is backed up first.
        </span>
      </div>
    </div>
  );
}

export type TileLayout = {
  /** Grid classes from the design's bento (s2, s3, s4, s6, swaprow). */
  className: string;
  style?: CSSProperties;
  textStyle?: CSSProperties;
  /** Tiles that the design stacks in pairs inside one s2 column. */
  stack?: boolean;
  Visual: () => ReactNode;
};

export const FEATURE_TILES: Record<string, TileLayout> = {
  progress: { className: "gc gt s4", style: { paddingBottom: "0" }, textStyle: { maxWidth: "520px" }, Visual: VisualProgress },
  backup: { className: "gc gt", style: { flex: "1" }, stack: true, Visual: VisualBackup },
  accounts: { className: "gc gt", style: { flex: "1" }, stack: true, Visual: VisualAccounts },
  rollback: { className: "gc gt s3", Visual: VisualRollback },
  urls: { className: "gc gt s3", Visual: VisualUrls },
  sqlite: { className: "gc gt s2", Visual: VisualSqlite },
  resumable: { className: "gc gt s2", Visual: VisualResumable },
  holding: { className: "gc gt s2", Visual: VisualHolding },
  swap: { className: "gc gt s6 swaprow", textStyle: { maxWidth: "460px" }, Visual: VisualSwap },
};

export const STEP_VISUALS: Record<string, () => ReactNode> = {
  receiver: VisualReceiver,
  connect: VisualConnect,
  publish: VisualPublish,
};
