/**
 * Product mock-ups from the approved design: pictures of the Shipcove app drawn
 * in HTML. They are decoration (aria-hidden) and stay in code; WordPress only
 * picks which one a card shows.
 */
import { Av, Icon, Logo } from "./icons";

/** The "Ready to publish" card from the app's Publish screen. */
export function ReadyCard() {
  return (
    <div className="box" style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
        <span
          style={{
            width: "36px",
            height: "36px",
            borderRadius: "50%",
            background: "#ecfdf3",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="check" color="#12b76a" strokeWidth={2.4} />
        </span>
        <div>
          <b style={{ display: "block", fontSize: "15px" }}>Ready to publish</b>
          <span style={{ fontSize: "12px", color: "#5b6376" }}>Everything checks out</span>
        </div>
      </div>
      <p style={{ margin: "0", fontSize: "12.5px", lineHeight: "1.5", color: "#344054" }}>
        <b>Harbor Cafe</b> will replace the live site at <b>example.com/shop</b>.
      </p>
      <span
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "8px",
          height: "40px",
          borderRadius: "8px",
          background: "#4f46e5",
          color: "#fff",
          fontSize: "13px",
          fontWeight: "600",
        }}
      >
        <Icon name="rocket" size={15} color="#fff" /> Publish to live site
      </span>
      <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12px", color: "#475467" }}>
        <span style={{ display: "flex", gap: "8px" }}>
          <Icon name="shield" size={14} color="#667085" /> Production is backed up first.
        </span>
        <span style={{ display: "flex", gap: "8px" }}>
          <Icon name="undo" size={14} color="#667085" /> You can roll back from History.
        </span>
        <span style={{ display: "flex", gap: "8px" }}>
          <Icon name="users" size={14} color="#667085" /> Production's user accounts are kept.
        </span>
      </div>
      <div style={{ borderTop: "1px solid #eef0f3", paddingTop: "12px", display: "flex", flexDirection: "column", gap: "6px" }}>
        <span style={{ fontSize: "11px", color: "#5b6376" }}>Last publish</span>
        <span style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: "600" }}>
          Dec 17, 5:21 PM <span className="ok">● completed</span>
        </span>
        <span style={{ fontSize: "12.5px", fontWeight: "600", color: "#4f46e5" }}>View in History →</span>
      </div>
    </div>
  );
}

/** The app window on the Publish screen (hero of Home and Download). */
export function AppWindow() {
  return (
    <div className="app" aria-hidden="true">
      <div className="app-bar">
        <Logo size={14} />
        <span>Shipcove</span>
      </div>
      <div className="app-body">
        <div className="app-side">
          <div style={{ display: "flex", alignItems: "center", gap: "12px", padding: "10px 6px 18px" }}>
            <Logo size={36} />
            <div>
              <b style={{ display: "block", fontSize: "15px", fontWeight: "600", color: "#fff" }}>Shipcove</b>
              <span style={{ fontSize: "12px", color: "#9ca0a8" }}>Studio → Live site</span>
            </div>
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "4px 8px 8px",
              fontSize: "12.5px",
              color: "#c2c5cc",
            }}
          >
            Studio sites <Icon name="plus" size={14} color="#9ca0a8" />
          </div>
          <div className="site on">
            <Av t="HC" />
            <div>
              <b>Harbor Cafe</b>
              <span>SQLite · WordPress 7.2</span>
            </div>
          </div>
          <div className="site">
            <Av t="BA" />
            <div>
              <b>Bakery</b>
              <span>SQLite · WordPress 7.2</span>
            </div>
          </div>
          <div className="site">
            <Av t="P2" />
            <div>
              <b>Portfolio 2027</b>
              <span>SQLite · WordPress 7.1</span>
            </div>
          </div>
          <div className="site">
            <Av t="OS" />
            <div>
              <b>Old shop</b>
              <span>Database unknown</span>
            </div>
          </div>
          <div
            style={{
              marginTop: "auto",
              borderTop: "1px solid #333",
              padding: "14px 8px 10px",
              display: "flex",
              justifyContent: "space-between",
              fontSize: "13px",
              color: "#d4d6db",
            }}
          >
            <span style={{ display: "flex", gap: "10px", alignItems: "center" }}>
              <Icon name="server" size={16} color="#9ca0a8" /> Target hosts
            </span>
            <span style={{ color: "#9ca0a8" }}>3</span>
          </div>
          <div
            style={{
              borderTop: "1px solid #333",
              padding: "12px 8px 0",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              fontSize: "11.5px",
              color: "#9ca0a8",
            }}
          >
            <span>
              <span style={{ color: "#12b76a" }}>●</span> Engine connected
            </span>
            <span>Version 0.8.0</span>
          </div>
        </div>
        <div className="app-main">
          <div style={{ display: "flex", alignItems: "center", gap: "14px", padding: "18px 28px 12px" }}>
            <Av t="HC" big />
            <div style={{ minWidth: "0" }}>
              <b style={{ display: "block", fontSize: "17px", fontWeight: "600" }}>Harbor Cafe</b>
              <span
                className="mono"
                style={{
                  display: "block",
                  fontSize: "11px",
                  color: "#5b6376",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                C:\Users\you\Studio\harbor-cafe · WordPress 7.2 · PHP 8.4
              </span>
            </div>
          </div>
          <div className="tabs">
            <span className="on">Publish</span>
            <span>History</span>
            <span>Studio sites</span>
          </div>
          <div style={{ padding: "18px 28px 0" }} className="hide-m">
            <b style={{ display: "block", fontSize: "17px" }}>Publish</b>
            <span style={{ display: "block", marginTop: "4px", fontSize: "12.5px", color: "#5b6376" }}>
              Send a WordPress Studio site to your live WordPress site over HTTPS. Production is backed up before anything is replaced.
            </span>
          </div>
          <div className="pub">
            <div style={{ display: "flex", flexDirection: "column", gap: "14px", minWidth: "0" }}>
              <div className="box" style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ display: "flex", gap: "12px" }}>
                  <span
                    style={{
                      flex: "none",
                      width: "34px",
                      height: "34px",
                      borderRadius: "8px",
                      background: "#f2f4f7",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Icon name="folder" size={16} color="#475467" />
                  </span>
                  <div style={{ minWidth: "0", flex: "1" }}>
                    <span style={{ fontSize: "11px", color: "#5b6376" }}>From · Studio site on this computer</span>
                    <b style={{ display: "block", fontSize: "15px", marginTop: "2px" }}>Harbor Cafe</b>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "8px" }}>
                      <span className="tag">SQLite</span>
                      <span className="tag">WordPress 7.2 · PHP 8.4</span>
                    </div>
                  </div>
                  <span className="hide-m" style={{ fontSize: "12px", fontWeight: "500", color: "#4f46e5" }}>
                    Change ⌄
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", paddingLeft: "16px" }}>
                  <span style={{ width: "1px", height: "18px", background: "#6366f1" }}></span>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "3px 9px",
                      border: "1px solid #e6e8ef",
                      borderRadius: "999px",
                      fontSize: "11px",
                      color: "#344054",
                    }}
                  >
                    <Icon name="lock" size={11} color="#475467" /> Sent over HTTPS
                  </span>
                </div>
                <div style={{ display: "flex", gap: "12px" }}>
                  <span
                    style={{
                      flex: "none",
                      width: "34px",
                      height: "34px",
                      borderRadius: "8px",
                      background: "#eef2ff",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Icon name="server" size={16} color="#4f46e5" />
                  </span>
                  <div style={{ minWidth: "0", flex: "1" }}>
                    <span style={{ fontSize: "11px", color: "#5b6376" }}>To · Target host</span>
                    <b style={{ display: "block", fontSize: "15px", marginTop: "2px" }}>example.com</b>
                    <span style={{ display: "block", fontSize: "12px", color: "#4f46e5", marginTop: "2px" }}>https://example.com/shop</span>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "8px" }}>
                      <span className="ok">● connected</span>
                      <span style={{ fontSize: "11.5px", color: "#5b6376" }}>Last checked 2 min ago</span>
                    </div>
                  </div>
                  <span className="hide-m" style={{ fontSize: "12px", fontWeight: "500", color: "#4f46e5" }}>
                    Change ⌄
                  </span>
                </div>
              </div>
              <div className="box hide-m" style={{ padding: "14px 18px 6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: "8px" }}>
                  <b style={{ fontSize: "13px" }}>Before you publish</b>
                  <span className="chip" style={{ background: "#ecfdf3", color: "#067647" }}>
                    5 passed
                  </span>
                </div>
                <div className="chk">
                  <i>
                    <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
                  </i>
                  <span>Deployment engine is connected</span>
                  <em className="hide-m">This computer</em>
                </div>
                <div className="chk">
                  <i>
                    <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
                  </i>
                  <span>Access key is saved for this target</span>
                  <em className="hide-m">Secure storage</em>
                </div>
                <div className="chk">
                  <i>
                    <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
                  </i>
                  <span>Connection test passed</span>
                  <em className="hide-m">2 min ago</em>
                </div>
                <div className="chk">
                  <i>
                    <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
                  </i>
                  <span>Receiver plugin 1.2.0 answered</span>
                  <em className="hide-m">On the server</em>
                </div>
                <div className="chk">
                  <i>
                    <Icon name="check" size={12} color="#12b76a" strokeWidth={2.6} />
                  </i>
                  <span>Enough disk space on the server</span>
                  <em className="hide-m">On the server</em>
                </div>
              </div>
            </div>
            <ReadyCard />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The receiver plugin's Deployments table in wp-admin (Download page). */
export function ReceiverHistory() {
  return (
    <div className="scr" aria-hidden="true">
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
                <th scope="col" className="hide-m" style={{ padding: "10px 14px", fontWeight: "500", color: "#667085", fontSize: "12px" }}>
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
                <td className="hide-m" style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3", color: "#475467" }}>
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
                <td className="hide-m" style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3", color: "#475467" }}>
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
                <td className="hide-m" style={{ padding: "11px 14px", borderTop: "1px solid #eef0f3", color: "#475467" }}>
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
