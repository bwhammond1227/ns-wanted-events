// NS Wanted Events — share card image.
// GET /api/card?id=<want id> → 1200x800 PNG: the want, its "I'm in" count,
// voter avatars, and a "See the board" pill at the bottom. Used as the one
// image embed when someone casts a want; tapping it opens the app (the cast
// embeds /api/share?id=<id>, whose embed image is this card).

// @vercel/og is ESM-only: loaded with a dynamic import inside the handler.

function h(type, style, children, extra) {
  const props = { style: style || {} };
  if (children !== undefined) props.children = children;
  if (extra) Object.assign(props, extra);
  return { type, props };
}

const PURPLE = "#7959FF";
const DEEP = "#5B3DF0";

function avatar(person, size) {
  if (person && person.pfp_url) {
    return h("img", {
      width: size, height: size, borderRadius: size / 2,
      border: "4px solid rgba(255,255,255,0.85)", objectFit: "cover"
    }, undefined, { src: person.pfp_url });
  }
  const name = (person && (person.display_name || person.username) || "?").trim();
  return h("div", {
    width: size, height: size, borderRadius: size / 2,
    background: "rgba(255,255,255,0.22)", border: "4px solid rgba(255,255,255,0.85)",
    display: "flex", alignItems: "center", justifyContent: "center",
    color: "#fff", fontSize: size * 0.42, fontWeight: 700
  }, name.slice(0, 1).toUpperCase());
}

module.exports = async (req, res) => {
  const { ImageResponse } = await import("@vercel/og");
  const host = req.headers.host || "ns-wanted-events.vercel.app";
  const origin = (host.startsWith("localhost") || host.startsWith("127.")) ? "http://" + host : "https://" + host;
  const q = req.query || {};
  const id = String(q.id || "");

  let want = null;
  try {
    const r = await fetch(origin + "/api/board");
    const data = await r.json();
    if (data && data.wants) want = data.wants.find(w => w.id === id) || data.wants[0];
  } catch (e) { /* render the generic card */ }

  const title = want ? want.title : "What should NS do next?";
  const count = want ? want.vote_count : 0;
  const threshold = 5;
  const status = want ? want.status : "gathering";
  const voters = want ? want.votes.slice(0, 6) : [];
  const poster = want ? want.poster : null;

  const statusText =
    status === "happening" && want.claim
      ? "Happening · " + want.claim.date + " " + want.claim.time + (want.claim.place ? " · " + want.claim.place : "")
      : status === "ready"
        ? "READY — claimed by nobody yet. Organize it."
        : count + " / " + threshold + " I'm in — " + (threshold - count) + " more to make it happen";

  const tree = h("div", {
    width: 1200, height: 800, display: "flex", flexDirection: "column",
    background: "linear-gradient(135deg, " + PURPLE + ", " + DEEP + ")",
    color: "#fff", padding: "56px 64px", fontFamily: "sans-serif"
  }, [
    h("div", { display: "flex", alignItems: "center", justifyContent: "space-between" }, [
      h("div", { fontSize: 30, fontWeight: 700, letterSpacing: 2 }, "NS WANTED EVENTS"),
      poster ? h("div", { display: "flex", alignItems: "center", gap: 12 }, [
        avatar(poster, 44),
        h("div", { fontSize: 26, color: "rgba(255,255,255,0.9)" },
          "wanted by @" + (poster.username || "someone"))
      ]) : h("div", {})
    ]),
    h("div", {
      fontSize: title.length > 60 ? 54 : 66, fontWeight: 800, lineHeight: 1.12,
      marginTop: 44, display: "flex"
    }, title),
    want && want.details
      ? h("div", { fontSize: 30, color: "rgba(255,255,255,0.88)", marginTop: 20, display: "flex" }, want.details)
      : h("div", {}),
    h("div", { display: "flex", alignItems: "center", marginTop: "auto", gap: 18 }, [
      h("div", { display: "flex" }, voters.map(v => avatar(v, 62))),
      h("div", { fontSize: 30, fontWeight: 600, marginLeft: 10, display: "flex" }, statusText)
    ]),
    h("div", { display: "flex", marginTop: 34 }, [
      h("div", {
        background: "#fff", color: DEEP, fontSize: 30, fontWeight: 800,
        padding: "16px 42px", borderRadius: 999, display: "flex"
      }, "See the board")
    ])
  ]);

  const img = new ImageResponse(tree, { width: 1200, height: 800 });
  const buf = Buffer.from(await img.arrayBuffer());
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
  res.status(200).send(buf);
};
