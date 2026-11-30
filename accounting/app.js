// StyleARZ Accounting — standalone module served at https://accountings.stylearz.com
// Reads live sales, orders, inventory and users from the main StyleARZ database (read-only),
// and stores every accounting record in its own database.
process.env.NODE_ENV = process.env.NODE_ENV || "production";

const fs = require("fs");
const path = require("path");
const express = require("express");
const { createRouter, UPLOADS_DIR } = require("./server/routes");
const { ensureAcctSchema } = require("./server/acctStore");

const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.PORT || 4100);

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "8mb" }));

app.get("/api/health", (req, res) => res.json({ ok: true, service: "stylearz-accounting" }));
app.use("/api", createRouter());

fs.mkdirSync(path.join(UPLOADS_DIR, "expenses"), { recursive: true });
app.use("/uploads", express.static(UPLOADS_DIR));

app.use(express.static(PUBLIC_DIR));
app.get("*", (req, res) => {
  if (req.path.startsWith("/api/") || req.path.startsWith("/uploads/")) {
    return res.status(404).json({ error: "Not found." });
  }
  const index = path.join(PUBLIC_DIR, "index.html");
  if (!fs.existsSync(index)) return res.status(503).send("Accounting app is not built yet.");
  res.sendFile(index);
});

ensureAcctSchema()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`StyleARZ Accounting listening on port ${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Failed to start accounting app:", error);
    process.exit(1);
  });
