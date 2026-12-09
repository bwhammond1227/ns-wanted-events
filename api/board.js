// NS Wanted Events — shared board API.
// GET  /api/board            → { wants: [...] }  (active wants, most votes first)
// POST /api/board {action:"post",  title, details, user}
// POST /api/board {action:"vote",  id, user}              (toggles "I'm in")
// POST /api/board {action:"claim", id, date, time, place, user}
//
// A want is "gathering" until it reaches 5 votes ("ready"), then anyone can
// claim it with a date/time/place and it becomes "happening" (voters are the
// soft RSVPs). Wants expire 30 days after posting. Duplicate titles are
// rejected with a pointer to the existing want.
//
// Storage: Upstash Redis REST when UPSTASH_REDIS_REST_URL/TOKEN (or the
// Vercel KV names KV_REST_API_URL/TOKEN) are set — one JSON doc at board:v1.
// Without them (local preview), falls back to a JSON file / in-memory so the
// app still runs end to end.
// Identity: the client sends its Farcaster context user; when NEYNAR_API_KEY
// is set the server re-resolves the profile from the FID via Neynar, so
// display names and avatars cannot be spoofed from the client.

const KEY = "board:v1";
const THRESHOLD = 5;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const NEYNAR = "https://api.neynar.com/v2/farcaster";

const SAMPLE_VOTERS = [
  { fid: 0, username: "sample_maya", display_name: "Maya (sample)", pfp_url: "" },
  { fid: 0, username: "sample_tom", display_name: "Tom (sample)", pfp_url: "" },
  { fid: 0, username: "sample_priya", display_name: "Priya (sample)", pfp_url: "" },
  { fid: 0, username: "sample_leo", display_name: "Leo (sample)", pfp_url: "" },
  { fid: 0, username: "sample_sana", display_name: "Sana (sample)", pfp_url: "" }
];

function seed() {
  const now = Date.now();
  const mk = (id, title, details, poster, voteCount, ageDays) => ({
    id,
    title,
    details,
    sample: true,
    poster,
    created_at: now - ageDays * 24 * 60 * 60 * 1000,
    votes: SAMPLE_VOTERS.slice(0, voteCount),
    claim: null
  });
  return {
    wants: [
      mk("sample-hike", "Sunrise hike to the hills above the city",
        "Early start, coffee at the top. Back by breakfast.",
        SAMPLE_VOTERS[0], 4, 1),
      mk("sample-poker", "Texas Hold'em poker night",
        "Low stakes, winner picks the playlist.",
        SAMPLE_VOTERS[1], 3, 2),
      mk("sample-dinner", "Founder dinner: pricing horror stories",
        "Eight seats, everyone brings one pricing mistake.",
        SAMPLE_VOTERS[2], 5, 3),
      mk("sample-workshop", "Workshop: ship a mini app in an hour",
        "Bring a laptop, leave with something live.",
        SAMPLE_VOTERS[3], 2, 1),
      mk("sample-pickleball", "Pickleball ladder night",
        "All levels. Losers fetch the balls.",
        SAMPLE_VOTERS[4], 1, 4)
    ]
  };
}

// ---------- storage ----------
function redisEnv() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url, token } : null;
}

async function redisCmd(env, cmd) {
  const r = await fetch(env.url, {
    method: "POST",
    headers: { Authorization: "Bearer " + env.token, "Content-Type": "application/json" },
    body: JSON.stringify(cmd)
  });
  if (!r.ok) throw new Error("redis " + r.status);
  return r.json();
}

let memDoc = null;
async function loadBoard() {
  const env = redisEnv();
  if (env) {
    const out = await redisCmd(env, ["GET", KEY]);
    if (out && out.result) {
      try { return JSON.parse(out.result); } catch (e) { /* fall through to seed */ }
    }
    const doc = seed();
    await redisCmd(env, ["SET", KEY, JSON.stringify(doc)]);
    return doc;
  }
  if (!memDoc) {
    try {
      const fs = require("fs");
      memDoc = JSON.parse(fs.readFileSync("/tmp/ns-wanted-board.json", "utf8"));
    } catch (e) {
      memDoc = seed();
    }
  }
  return memDoc;
}

async function saveBoard(doc) {
  const env = redisEnv();
  if (env) {
    await redisCmd(env, ["SET", KEY, JSON.stringify(doc)]);
    return;
  }
  memDoc = doc;
  try {
    require("fs").writeFileSync("/tmp/ns-wanted-board.json", JSON.stringify(doc));
  } catch (e) { /* in-memory only */ }
}

// ---------- helpers ----------
async function resolveUser(user) {
  const fid = Number(user && user.fid) || 0;
  const fallback = {
    fid,
    username: String((user && user.username) || "guest").slice(0, 64),
    display_name: String((user && user.display_name) || (user && user.username) || "Guest").slice(0, 64),
    pfp_url: String((user && user.pfp_url) || "").slice(0, 512)
  };
  const key = process.env.NEYNAR_API_KEY;
  if (!key || !fid) return fallback;
  try {
    const r = await fetch(NEYNAR + "/user/bulk?fids=" + fid, {
      headers: { "x-api-key": key, accept: "application/json" }
    });
    if (!r.ok) return fallback;
    const data = await r.json();
    const u = data && data.users && data.users[0];
    if (!u) return fallback;
    return {
      fid,
      username: u.username || fallback.username,
      display_name: u.display_name || fallback.display_name,
      pfp_url: u.pfp_url || fallback.pfp_url
    };
  } catch (e) {
    return fallback;
  }
}

function statusOf(w) {
  if (w.claim) return "happening";
  if (w.votes.length >= THRESHOLD) return "ready";
  return "gathering";
}

function pubWant(w) {
  return {
    id: w.id,
    title: w.title,
    details: w.details || "",
    sample: !!w.sample,
    poster: w.poster,
    created_at: w.created_at,
    votes: w.votes,
    vote_count: w.votes.length,
    status: statusOf(w),
    claim: w.claim || null
  };
}

function active(doc) {
  const now = Date.now();
  return doc.wants.filter(w => now - w.created_at < MAX_AGE_MS);
}

function norm(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

// ---------- handler ----------
module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  try {
    const doc = await loadBoard();
    doc.wants = active(doc);

    if (req.method === "GET") {
      const wants = doc.wants.map(pubWant)
        .sort((a, b) => b.vote_count - a.vote_count || a.created_at - b.created_at);
      res.status(200).send(JSON.stringify({ wants, threshold: THRESHOLD }));
      return;
    }

    if (req.method !== "POST") {
      res.status(405).send(JSON.stringify({ error: "method not allowed" }));
      return;
    }

    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch (e) { body = {}; }
    }
    body = body || {};
    const user = await resolveUser(body.user || {});
    const action = body.action;

    if (action === "post") {
      const title = String(body.title || "").trim().slice(0, 90);
      const details = String(body.details || "").trim().slice(0, 140);
      if (!title) {
        res.status(400).send(JSON.stringify({ error: "Give your want a title." }));
        return;
      }
      const dup = doc.wants.find(w => norm(w.title) === norm(title));
      if (dup) {
        res.status(409).send(JSON.stringify({
          error: "Already on the board — add your I'm in there.",
          existing_id: dup.id
        }));
        return;
      }
      const want = {
        id: "w" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
        title,
        details,
        sample: false,
        poster: user,
        created_at: Date.now(),
        votes: [user],
        claim: null
      };
      doc.wants.push(want);
      await saveBoard(doc);
      res.status(200).send(JSON.stringify({ want: pubWant(want) }));
      return;
    }

    if (action === "vote") {
      const w = doc.wants.find(x => x.id === body.id);
      if (!w) {
        res.status(404).send(JSON.stringify({ error: "That want is gone." }));
        return;
      }
      const i = w.votes.findIndex(v => v.fid === user.fid && user.fid !== 0);
      if (i >= 0) w.votes.splice(i, 1);
      else w.votes.push(user);
      await saveBoard(doc);
      res.status(200).send(JSON.stringify({ want: pubWant(w) }));
      return;
    }

    if (action === "claim") {
      const w = doc.wants.find(x => x.id === body.id);
      if (!w) {
        res.status(404).send(JSON.stringify({ error: "That want is gone." }));
        return;
      }
      if (w.claim) {
        res.status(409).send(JSON.stringify({ error: "Already claimed." }));
        return;
      }
      if (w.votes.length < THRESHOLD) {
        res.status(409).send(JSON.stringify({ error: "Not ready yet — it needs " + THRESHOLD + " I'm ins." }));
        return;
      }
      const date = String(body.date || "").slice(0, 10);
      const time = String(body.time || "").slice(0, 5);
      const place = String(body.place || "").trim().slice(0, 80);
      if (!date || !time) {
        res.status(400).send(JSON.stringify({ error: "Pick a date and time." }));
        return;
      }
      w.claim = { by: user, date, time, place };
      await saveBoard(doc);
      res.status(200).send(JSON.stringify({ want: pubWant(w) }));
      return;
    }

    res.status(400).send(JSON.stringify({ error: "unknown action" }));
  } catch (e) {
    res.status(500).send(JSON.stringify({ error: "board error: " + (e && e.message || e) }));
  }
};
