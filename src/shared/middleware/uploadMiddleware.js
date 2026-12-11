import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { PROJECT_ROOT } from "../utils/esmPath.js";

// In-memory file uploader for spreadsheets (Excel .xlsx, .xls, and .csv up to 25MB)
const contactStorage = multer.memoryStorage();
const contactUpload = multer({
  storage: contactStorage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB limit
  fileFilter: (req, file, cb) => {
    const allowed = [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel",
      "text/csv",
      "application/csv"
    ];
    if (
      allowed.includes(file.mimetype) ||
      file.originalname.match(/\.(xlsx|xls|csv)$/i)
    ) {
      cb(null, true);
    } else {
      cb(new Error("Only Excel (.xlsx, .xls) and CSV (.csv) files are allowed."));
    }
  }
});

// Onboarding spreadsheet memory upload (caps at 30MB hard limit so validateSpreadsheetFile enforces configured MB + extension/signature rules)
const onboardingUploadRaw = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 }
}).single("file");

function onboardingSpreadsheetUpload(req, res, next) {
  onboardingUploadRaw(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        success: false,
        code: "OVERSIZED_WORKBOOK",
        message: "Uploaded spreadsheet exceeds maximum allowed file size limit."
      });
    }
    return res.status(400).json({
      success: false,
      code: err.code || "UPLOAD_ERROR",
      message: err.message || "Spreadsheet upload failed."
    });
  });
}

// Dedicated Media Uploader with Safe Filename Handling (Images, Documents, Videos up to 30MB)
const mediaStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(PROJECT_ROOT, "public", "uploads");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".jpg";
    const safeExt = ext.replace(/[^a-zA-Z0-9.]/g, "").toLowerCase();
    const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, "_");
    cb(null, `media_${Date.now()}_${base}${safeExt}`);
  }
});

const mediaUpload = multer({
  storage: mediaStorage,
  limits: { fileSize: 30 * 1024 * 1024 }, // 30MB
  fileFilter: (req, file, cb) => {
    // Strictly prohibit SVG, HTML, and executable extensions to prevent Stored XSS
    if (
      file.mimetype === "image/svg+xml" ||
      file.originalname.match(/\.(svg|html|htm|xhtml|xml|js|exe|bat|cmd|sh|php)$/i)
    ) {
      return cb(new Error("File type not allowed for security reasons. SVGs and executable files are prohibited."));
    }

    const allowedMimes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
      "video/mp4",
      "video/3gpp"
    ];
    const allowedExts = /\.(jpg|jpeg|png|webp|pdf|mp4|3gp)$/i;

    if (
      (allowedMimes.includes(file.mimetype) || file.mimetype.startsWith("image/") || file.mimetype.startsWith("video/")) &&
      file.originalname.match(allowedExts)
    ) {
      cb(null, true);
    } else {
      cb(new Error("Only standard image files (JPG, PNG, WEBP), PDF documents, or MP4 videos are allowed."));
    }
  }
});

export {
  contactUpload,
  mediaUpload,
  onboardingSpreadsheetUpload
};
export default {
  contactUpload,
  mediaUpload
};

