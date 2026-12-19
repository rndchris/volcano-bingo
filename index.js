import express from "express";
import fs from "fs";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
const port = 3500;
var cardCounter = 0;

function parseReplaceLimit(raw, fallback = 3) {
    if (raw === undefined || raw === null || String(raw).trim() === "") {
        return fallback;
    }
    const parsed = Number.parseInt(String(raw), 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 24) {
        return fallback;
    }
    return parsed;
}

const replaceLimit = parseReplaceLimit(process.env.REPLACE_LIMIT, 3);

function loadTropeFile(filePath, label) {
    const data = fs.readFileSync(filePath, "utf8");
    const list = data
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    console.log(list.length + " tropes loaded to " + label);
    if (list.length < 24) {
        throw new Error(`Insufficient tropes for bingo card generation in ${filePath}`);
    }
    return list;
}

const tropes = loadTropeFile("./tropes.txt", "main card generator");
//For bingo cards using full trope list instead of just the most common ones
const allTropes = loadTropeFile("./all-tropes.txt", "all tropes card generator");

const MOVIE_SUGGESTIONS = [
    "Dante's Peak (1997)",
    "Volcano (1997)",
    "Volcano: Fire on the Mountain (1997)",
    "Supervolcano (2003)",
    "When Time Ran Out (1980)",
    "Eruption (2009)",
    "Super Eruption (2011)",
    "Skyfire (2021)",
    "Destruction: LA",
    "Miami Magma",
    "Volcano: Disaster Zone in New York",
];

const VALID_HOST_PATTERN = /^(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::\d{1,5})?$/i;

function getBaseUrl(req) {
    const configured = process.env.SITE_URL?.trim();
    if (configured) {
        try {
            const parsed = new URL(configured);
            if (parsed.protocol === "http:" || parsed.protocol === "https:") {
                return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
            }
        } catch {
            // Fall through to validated request origin if SITE_URL is malformed
        }
    }
    const protocol = req.protocol === "https" ? "https" : "http";
    const rawHost = (req.get("host") || "").trim();
    const host = VALID_HOST_PATTERN.test(rawHost) ? rawHost : `localhost:${port}`;
    return `${protocol}://${host}`;
}

function escapeXml(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

function buildSeoData(req, { isExpanded = false } = {}) {
    const baseUrl = getBaseUrl(req);
    const allTropeCount = allTropes.length;
    const siteName = "Erupt: Volcano Disaster Movie Bingo";
    const canonicalUrl = isExpanded ? `${baseUrl}/expanded` : `${baseUrl}/`;
    const ogImageUrl = `${baseUrl}/assets/images/og-volcano-bingo.png`;
    const title = isExpanded
        ? "Expanded Mode — Erupt: Volcano Disaster Movie Bingo"
        : "Erupt: Volcano Disaster Movie Bingo — Free Interactive Bingo Game";
    const description = isExpanded
        ? `Play Erupt Expanded Edition with all ${allTropeCount} volcano disaster movie tropes. Generate harder random bingo cards for movie night and track your VEI eruptions.`
        : "Play Erupt, a free volcano disaster movie bingo game. Generate random cards for Dante's Peak, Volcano, and more, swap tropes, and track your VEI score.";

    const structuredData = {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: siteName,
        url: canonicalUrl,
        description,
        applicationCategory: "GameApplication",
        operatingSystem: "Any",
        browserRequirements: "Requires JavaScript",
        isAccessibleForFree: true,
        image: ogImageUrl,
        offers: {
            "@type": "Offer",
            price: "0",
            priceCurrency: "USD",
        },
        author: {
            "@type": "Person",
            name: "Christopher Coffman",
        },
    };

    return {
        title,
        description,
        siteName,
        canonicalUrl,
        ogImageUrl,
        movies: MOVIE_SUGGESTIONS,
        jsonLd: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
    };
}

app.use(express.static("public"));

app.use("/api", (req, res, next) => {
    res.set("X-Robots-Tag", "noindex, nofollow");
    next();
});

app.get("/robots.txt", (req, res) => {
    const baseUrl = getBaseUrl(req);
    res.type("text/plain");
    res.send(
        [
            "User-agent: *",
            "Allow: /",
            "Disallow: /api/",
            "",
            `Sitemap: ${baseUrl}/sitemap.xml`,
            "",
        ].join("\n")
    );
});

app.get("/sitemap.xml", (req, res) => {
    const baseUrl = escapeXml(getBaseUrl(req));
    res.type("application/xml");
    res.send(
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        `  <url>\n` +
        `    <loc>${baseUrl}/</loc>\n` +
        `    <changefreq>monthly</changefreq>\n` +
        `    <priority>1.0</priority>\n` +
        `  </url>\n` +
        `  <url>\n` +
        `    <loc>${baseUrl}/expanded</loc>\n` +
        `    <changefreq>monthly</changefreq>\n` +
        `    <priority>0.8</priority>\n` +
        `  </url>\n` +
        `</urlset>\n`
    );
});

app.get("/", (req,res) => {
    let squares = generateCard();
    cardCounter++;
    console.log(Date() + req.ip + " Requested a Bingo Card. " + cardCounter + " total cards requested since last restart.");
    res.render("index.ejs", {
        trope: squares,
        replaceLimit: replaceLimit,
        seo: buildSeoData(req, { isExpanded: false }),
    });
})

app.get("/expanded", (req,res) => {
    let squares = generateExpandedCard();
    cardCounter++;
    console.log(Date() + req.ip + " Requested a Bingo Card. " + cardCounter + " total cards requested since last restart.");
    res.render("index.ejs", {
        trope: squares,
        replaceLimit: replaceLimit,
        seo: buildSeoData(req, { isExpanded: true }),
    });
})

app.get("/api/trope", (req,res) => {
    let rando = Math.floor(Math.random() * tropes.length);
    let trope = tropes[rando];
    res.json(trope);
})

app.get("/api/tropes", (req,res) => {
    res.json(tropes);
})

app.get("/api/allTropes", (req,res) => {
    res.json(allTropes);
})

app.listen(port,() =>{
    console.log("Listening on port " + port);
})

function generateCard(){
    let tropePool = tropes.slice();
    let cardTropes = []
    let rando = 0
    for (let i = 0; i<24; i++){
        rando = Math.floor(Math.random()*tropePool.length);
        cardTropes[i] = tropePool[rando]
        tropePool.splice(rando, 1);
    }
    return cardTropes;
}

function generateExpandedCard(){
    let tropePool = allTropes.slice();
    let cardTropes = []
    let rando = 0
    for (let i = 0; i<24; i++){
        rando = Math.floor(Math.random()*tropePool.length);
        cardTropes[i] = tropePool[rando]
        tropePool.splice(rando, 1);
    }
    return cardTropes;
}

//currently unused; returns too big of values, so probably will discard.
function possibleBingoCards(){
    let possibleCards = 1
    for (let i = 1; i <= 24; i--){
        possibleCards = possibleCards * (tropes.length - i);
    }
    return possibleCards;
}