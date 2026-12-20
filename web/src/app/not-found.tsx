import Link from "next/link";

export default function NotFound() {
  return (
    <section className="pz shero">
      <div className="gridlines" />
      <div
        className="glow"
        style={{
          top: "-200px",
          width: "1100px",
          height: "640px",
          background: "radial-gradient(closest-side, rgba(99,102,241,.42), rgba(139,92,246,.16) 55%, rgba(7,8,13,0) 100%)",
        }}
      />
      <div className="wrap" style={{ position: "relative" }}>
        <div className="shero-in">
          <p className="kick">404</p>
          <h1 className="h1" style={{ maxWidth: "920px" }}>
            This page <span className="grad">sailed away.</span>
          </h1>
          <p className="lead" style={{ maxWidth: "640px" }}>
            The address may be old or mistyped. Everything about Shipcove starts on the home page.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "12px" }}>
            <Link className="btn btn-white" href="/">
              Go to the home page
            </Link>
            <Link className="btn btn-ghost" href="/download">
              Download Shipcove
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
