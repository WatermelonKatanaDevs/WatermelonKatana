const path = require("path");
const device = require("express-device");
const { makeFormToken } = require("./auth");

const PAGES = path.join(__dirname, "..", "Pages");
const MOBILE_TYPES = ["phone", "tablet"];

function detect(req, res, next) {
  const view = req.query.view; // ?view=mobile or ?view=desktop overrides
  req.isMobile =
    view === "mobile" ||
    (view !== "desktop" && MOBILE_TYPES.includes(req.device?.type));

  res.sendPage = (desktopPage, mobilePage = "/mobile/mobile.html") =>
    res.sendFile(PAGES + (req.isMobile ? mobilePage : desktopPage));

  next();
}

const mobileFormToken = (req, res, next) =>
  req.isMobile ? makeFormToken(req, res, next) : next();

module.exports = {
  mobileDetect: [device.capture(), detect],
  mobileFormToken
};