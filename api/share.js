// NS Wanted Events — share page for want casts.
// GET /api/share?id=<want id> → a tiny HTML page whose fc:miniapp embed
// image is that want's card (/api/card) and whose button launches the app.
// A cast embedding this URL shows ONE picture — the want card — and tapping
// anywhere on it opens NS Wanted Events.

module.exports = (req, res) => {
  const host = req.headers.host || "ns-wanted-events.vercel.app";
  const origin = "https://" + host;
  const q = req.query || {};
  const param = "id=" + encodeURIComponent(String(q.id || ""));
  const cardUrl = origin + "/api/card?" + param;
  const embed = {
    version: "1",
    imageUrl: cardUrl,
    button: {
      title: "See the board",
      action: {
        type: "launch_miniapp",
        name: "NS Wanted Events",
        url: origin + "/",
        splashImageUrl: origin + "/splash.png",
        splashBackgroundColor: "#7959FF"
      }
    }
  };
  const html = "<!doctype html><html><head><meta charset=\"utf-8\">" +
    "<title>NS Wanted Events</title>" +
    "<meta property=\"og:title\" content=\"NS Wanted Events\">" +
    "<meta property=\"og:description\" content=\"Events NS members want to happen. Vote I'm in, and at 5 it becomes real.\">" +
    "<meta property=\"og:image\" content=\"" + cardUrl + "\">" +
    "<meta name=\"fc:miniapp\" content='" + JSON.stringify(embed) + "'>" +
    "</head><body style=\"font-family:sans-serif;background:#7959FF;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\">" +
    "<p>Open NS Wanted Events to see the board.</p></body></html>";
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
  res.status(200).send(html);
};
