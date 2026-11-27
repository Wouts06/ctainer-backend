import multer from "multer";

// Event photos are compressed/resized client-side before upload (see the
// freight-frontend imageCompression util), so they should normally land
// here well under 1MB each — this limit is just a generous safety cap in
// case a client skips compression for some reason.
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

// Buffered in memory, not written to local disk — addEventPhoto streams
// the buffer straight on to Google Drive.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      return cb(new Error("Only image uploads are allowed"));
    }
    cb(null, true);
  }
});

export default upload;
