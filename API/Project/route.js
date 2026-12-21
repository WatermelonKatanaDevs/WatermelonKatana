const express = require("express");
const router = express.Router();

const Projects = require("../../Database/model/Projects");
const ProjectAPI = require("./project");
const poster = new ProjectAPI(Projects);
const { adminAuth, userAuth, checkAuth, verifyCsrfToken } = require("../../Middleware/auth");

poster.route(router,userAuth,adminAuth,checkAuth);
router.route("/verify/:id").get(adminAuth, poster.verify.bind(poster));
router.route("/unverify/:id").get(adminAuth, poster.unverify.bind(poster));
router.route("/content-locks/:id").put(adminAuth, verifyCsrfToken, poster.updateContentLocks.bind(poster));
router.route("/favorite/:id").get(userAuth, poster.favorite.bind(poster));
router.route("/play/:id").get(checkAuth, poster.play.bind(poster));
router.route("/editor-repository-rename").post(userAuth, poster.editorRepositoryRename.bind(poster));
router.route("/unfavorite/:id").get(userAuth, poster.unfavorite.bind(poster));

module.exports = router;
