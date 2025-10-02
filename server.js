const express = require("express");
const multer = require("multer");
const fs = require("fs").promises;
const fsSync = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const app = express();
const PORT = 3000;

// Root is user's home directory
const rootDirectory = os.homedir();
const upload = multer({ dest: path.join(__dirname, "uploads") });

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static("public"));

// KDE Plasma Notification Helper
function sendProgressNotification(appName, title, message, progress) {
  const args = [
    "--session",
    "--dest=org.freedesktop.Notifications",
    "--type=method_call",
    "/org/freedesktop/Notifications",
    "org.freedesktop.Notifications.Notify",
    "string:" + appName,
    "uint32:0",
    'string:""',
    "string:" + title,
    "string:" + message,
    "array:string:",
    `dict:string:int32:"value",int32:${progress}`,
    "int32:5000"
  ];
  spawn("dbus-send", args);
}

// Utility to safely resolve inside home
function resolvePath(userPath) {
  const fullPath = path.resolve(rootDirectory, "." + userPath);
  if (!fullPath.startsWith(rootDirectory)) {
    throw new Error("Access outside home is not allowed");
  }
  return fullPath;
}

// List directory
app.get("/api/list", async (req, res) => {
  try {
    const dirPath = resolvePath(req.query.path || "/");
    const items = await fs.readdir(dirPath, { withFileTypes: true });
    const files = items.map(item => ({
      name: item.name,
      type: item.isDirectory() ? "dir" : "file"
    }));
    res.json({ path: dirPath.replace(rootDirectory, ""), files });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Download file with progress
app.get("/api/download", (req, res) => {
  try {
    const filePath = resolvePath(req.query.path);
    const stat = fsSync.statSync(filePath);
    const totalSize = stat.size;
    let sentSize = 0;

    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${path.basename(filePath)}"`
    });

    const readStream = fsSync.createReadStream(filePath);

    readStream.on("data", chunk => {
      sentSize += chunk.length;
      const percent = Math.floor((sentSize / totalSize) * 100);
      if (percent % 5 === 0) { // update every 5%
        sendProgressNotification("File Explorer", "Downloading", path.basename(filePath), percent);
      }
    });

    readStream.on("end", () => {
      sendProgressNotification("File Explorer", "Download Complete", path.basename(filePath), 100);
    });

    readStream.pipe(res);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Upload file with progress
app.post("/api/upload", upload.single("file"), async (req, res) => {
  try {
    const destDir = resolvePath(req.body.path || "/");
    const destPath = path.join(destDir, req.file.originalname);
    const totalSize = fsSync.statSync(req.file.path).size;
    let copiedSize = 0;

    const readStream = fsSync.createReadStream(req.file.path);
    const writeStream = fsSync.createWriteStream(destPath);

    readStream.on("data", chunk => {
      copiedSize += chunk.length;
      const percent = Math.floor((copiedSize / totalSize) * 100);
      if (percent % 5 === 0) { // update every 5%
        sendProgressNotification("File Explorer", "Uploading", req.file.originalname, percent);
      }
    });

    readStream.on("end", async () => {
      sendProgressNotification("File Explorer", "Upload Complete", req.file.originalname, 100);
      await fs.unlink(req.file.path); // remove temp file
    });

    readStream.pipe(writeStream);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete
app.post("/api/delete", async (req, res) => {
  try {
    const targetPath = resolvePath(req.body.path);
    const stat = await fs.lstat(targetPath);
    if (stat.isDirectory()) {
      await fs.rm(targetPath, { recursive: true, force: true });
    } else {
      await fs.unlink(targetPath);
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Move
app.post("/api/move", async (req, res) => {
  try {
    const src = resolvePath(req.body.src);
    const dest = resolvePath(req.body.dest);
    await fs.rename(src, dest);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Copy
app.post("/api/copy", async (req, res) => {
  try {
    const src = resolvePath(req.body.src);
    const dest = resolvePath(req.body.dest);
    await fs.copyFile(src, dest);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`File Explorer running at http://localhost:${PORT}`);
});
