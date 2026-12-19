import type { DownloadContent, Settings } from "@/content/types";
import type { Release, ReleaseAsset } from "@/lib/github";
import { formatBytes } from "@/lib/format";
import { Icon } from "../icons";
import { AppWindow, ReceiverHistory } from "../mockups";
import { Hair, Ico, Phead, SubHero } from "../ui";

const BUILD_ASSET: Record<string, keyof Release["assets"]> = { windows: "windows", deb: "deb", appimage: "appimage" };
const BUILD_ANCHOR: Record<string, string> = { windows: "windows", deb: "linux", appimage: "appimage" };

function assetLine(asset: ReleaseAsset | undefined) {
  if (!asset) return null;
  return (
    <span className="mono" style={{ fontSize: "12px", color: "#7d8494", overflowWrap: "anywhere" }}>
      {asset.name}
      {asset.size ? ` · ${formatBytes(asset.size)}` : ""}
    </span>
  );
}

export function DownloadPage({ c, release, settings }: { c: DownloadContent; release: Release; settings: Settings }) {
  return (
    <>
      <SubHero
        hero={c.hero}
        innerStyle={{ paddingBottom: "64px" }}
        after={
          <div
            style={{
              maxWidth: "1040px",
              margin: "0 auto",
              height: "420px",
              overflow: "hidden",
              WebkitMaskImage: "linear-gradient(#000 55%, transparent)",
              maskImage: "linear-gradient(#000 55%, transparent)",
            }}
          >
            <AppWindow />
          </div>
        }
      >
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "8px" }}>
          <span className="dpill">App v{release.version}</span>
          {release.pluginVersion ? <span className="dpill">Plugin {release.pluginVersion}</span> : null}
          <a className="dpill" href={release.url || settings.releases_url}>
            {c.release_notes_label} <Icon name="arrow" size={13} />
          </a>
        </div>
      </SubHero>

      <section className="pz psec" style={{ paddingTop: "104px" }}>
        <div className="wrap">
          <Phead n={1} head={c.app} />
          <div className="g3 keep3" style={{ gap: "16px" }}>
            {c.builds.map((b) => {
              const key = BUILD_ASSET[b.visual];
              const asset = key ? release.assets[key] : undefined;
              const hot = Boolean(b.badge);
              return (
                <div key={b.title} id={BUILD_ANCHOR[b.visual]} className={hot ? "gc gt hot" : "gc gt"} style={{ scrollMarginTop: "24px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
                    <Ico name={b.icon} />
                    {b.badge ? (
                      <span className="chip" style={{ background: "#4f46e5", color: "#fff" }}>
                        {b.badge}
                      </span>
                    ) : null}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    <h3>{b.title}</h3>
                    {assetLine(asset)}
                  </div>
                  <p style={{ flex: "1" }}>{b.body}</p>
                  <a className={hot ? "btn btn-white" : "btn btn-ghost"} href={asset?.url || release.url || settings.releases_url}>
                    {b.link_label}
                  </a>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <Hair />
      <section className="pz psec" id="plugin">
        <div className="wrap split">
          <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
            <p className="kick">
              <i>02</i>
              {c.plugin.kicker}
            </p>
            <h2 className="dh2">{c.plugin.title}</h2>
            <p className="lead">{c.plugin.lead}</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {c.plugin.tags.map((t) => (
                <span className="dtag" key={t}>
                  {t}
                </span>
              ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "16px" }}>
              <a className="btn btn-white" href={release.assets.plugin?.url || release.url || settings.releases_url}>
                <Icon name="upload" size={16} /> {c.plugin.button_label}
              </a>
              {assetLine(release.assets.plugin)}
            </div>
          </div>
          <ReceiverHistory />
        </div>
      </section>

      <Hair />
      <section className="pz psec">
        <div className="wrap">
          <Phead n={3} head={c.after} />
          <div className="g2" style={{ gap: "20px" }}>
            <div className="gc gt">
              <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                <Ico name="file" />
                <h3>{c.checksum.title}</h3>
              </div>
              <p>
                {c.checksum.intro}
                {release.assets.sums ? (
                  <>
                    {" "}
                    <a href={release.assets.sums.url} style={{ color: "#a5b4fc" }}>
                      Download SHA256SUMS
                    </a>
                  </>
                ) : null}
              </p>
              <pre className="mono term">
                <span style={{ color: "#6b7385" }}>$</span> {c.checksum.command}
              </pre>
              <p style={{ fontSize: "14px" }}>{c.checksum.windows_note}</p>
            </div>
            <div className="gc gt hot">
              <span className="chip" style={{ alignSelf: "flex-start", background: "#4f46e5", color: "#fff" }}>
                {c.move.badge}
              </span>
              <h3 style={{ fontSize: "24px" }}>{c.move.title}</h3>
              <p>{c.move.body}</p>
              {c.move.link_url ? (
                <a className="alink" style={{ marginTop: "auto" }} href={c.move.link_url}>
                  {c.move.link_label} <Icon name="arrow" size={15} />
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
