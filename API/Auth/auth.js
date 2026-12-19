const Users = require("../../Database/model/Users");
const Projects = require("../../Database/model/Projects");
const Discussions = require("../../Database/model/Posts");
const Media = require("../../Database/model/Media");
const Profanity = require("../../util/js/censored");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { isadmin } = require("../../util/js/roles");

const jwtSecret = process.env["JWT_SECRET"];

function clampnum(value, min, max, fallback) {
  value = Number(value);
  if (!isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function sanitizepos(pos) {
  pos = pos || {};
  return {
    x: clampnum(pos.x, 0, 100, 50),
    y: clampnum(pos.y, 0, 100, 50),
    zoom: clampnum(pos.zoom, 100, 400, 100),
  };
}

function sanitizecolors(colors) {
  if (!Array.isArray(colors)) return [];
  const hex = /^#[0-9a-fA-F]{6}$/;
  return colors.filter(c => hex.test(c)).slice(0, 5);
}

function sanitizeflairpart(part, border) {
  part = part || {};
  const styles = ["rainbow", "custom"];
  const out = {
    enabled: !!part.enabled,
    style: styles.includes(part.style) ? part.style : "rainbow",
    colors: sanitizecolors(part.colors),
    angle: clampnum(part.angle, 0, 360, 90),
    speed: clampnum(part.speed, 1, 30, 6),
  };
  if (border) {
    out.thickness = clampnum(part.thickness, 1, 12, 4);
    out.glow = !!part.glow;
  }
  return out;
}

function sanitizeflair(flair) {
  flair = flair || {};
  return {
    name: sanitizeflairpart(flair.name, false),
    role: sanitizeflairpart(flair.role, false),
    avatar: sanitizeflairpart(flair.avatar, true),
    banner: sanitizeflairpart(flair.banner, true),
  };
}
exports.issueUserSession = function (res, user) {
  const maxAge = 3 * 60 * 60;
  const token = jwt.sign(
    { id: user._id, username: user.username, role: user.role },
    jwtSecret,
    { expiresIn: maxAge }
  );
  res.cookie("jwt", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: maxAge * 1000,
  });
  return token;
};

exports.register = async (req, res) => {
  const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
  const password = req.body.password;
  try {
    if (req.body.acceptedTerms !== true) {
      if (typeof res.locals.clearCookie === "function") res.locals.clearCookie();
      return res.status(400).json({ message: "You must agree to the Terms of Service." });
    }
    if (!/^[\w\d_-]{1,100}$/.test(username)) {
      throw { message: "Username can only contain letters, numbers, and underscores" };
    }
    if (/anon-[\w\d]{4,12}/i.test(username)) {
      throw { message: "Username cannot closely follow Anonymous aliases \"anon-xxxxxx\"" };
    }
    if (typeof password !== "string" || password.length < 8) {
      throw { message: "Password must be at least 8 characters" };
    }
    if (Profanity.isProfane(username)) {
      throw { message: "Oh no! This violates our TOS, please try another name" };
    }

    const hash = await bcrypt.hash(password, 10);
    const user = await Users.create({ username, password: hash, joinedAt: Date.now() });
    exports.issueUserSession(res, user);
    res.locals.clearCookie();
    return res.status(201).json({
      message: "User successfully created",
      user: user._id,
      role: user.role,
    });
  } catch (error) {
    if (typeof res.locals.clearCookie === "function") res.locals.clearCookie();
    return res.status(400).json({
      message: "User not successfully created",
      error: error.code === 11000
        ? "as there is an account already with this name"
        : error.message,
    });
  }
};

exports.login = async (req, res, next) => {
  const { username, password } = req.body;

  // Check if username and password is provided
  if (!username || !password) return res.status(400).json({
    message: "Username or Password not present",
  });
  try {
    const user = await Users.findOne({ username: String(username) });
    if (!user || !user.password) return res.status(400).json({ message: "Login not successful" });
    const result = await bcrypt.compare(password, user.password);
    if (!result) return res.status(400).json({ message: "Login not successful" });
    exports.issueUserSession(res, user);
    res.status(201).json({
      message: "User successfully Logged in",
      user: user._id,
      role: user.role,
    });
  } catch (error) {
    res.status(400).json({
      message: "An error occurred",
      error: error.message,
    });
  }
};

exports.update = async (req, res, next) => {
  const { username, avatar, banner, biography, mature, avatarpos, bannerpos, flair, signedinbanner, rolegradient, anonymous, showEmail, allowuserdata } = req.body;
  if (!username.match(/^[\w\d_-]+$/)) return res.status(400).json({ message: "Username can only contain letters, numbers, and underscores" });
  if (Profanity.isProfane(username)) { return res.status(400).json({ message: "Oh no! This violates our TOS, please try another name" }) }
  const mediapattern = /^(https?:\/\/|\/)[^"'<>]+$/;
  if (avatar && !mediapattern.test(avatar)) return res.status(400).json({ message: "Avatar is not a valid url" });
  if (banner && !mediapattern.test(banner)) return res.status(400).json({ message: "Banner is not a valid url" });
  const userId = res.locals.userToken?.id;
  try {
    const user = await Users.findById(userId);
    if (!user) return res.status(404).json({
      message: "User not found",
    });
    if (user.username !== username) {
      const postedProjects = await Projects.find({ posterId: userId });
      for (var i = 0; i < postedProjects.length; i++) {
        postedProjects[i].poster = username;
        await postedProjects[i].save();
      }
      const postedDiscussions = await Discussions.find({ posterId: userId });
      for (var i = 0; i < postedDiscussions.length; i++) {
        postedDiscussions[i].poster = username;
        await postedDiscussions[i].save();
      }
      const postedMedia = await Media.find({ posterId: userId });
      for (var i = 0; i < postedMedia.length; i++) {
        postedMedia[i].poster = username;
        await postedMedia[i].save();
      }
    }
    user.username = username;
    user.avatar = avatar;
    user.banner = banner;
    user.biography = Profanity.censorText(biography);
    user.mature = mature;
    if (avatarpos) user.avatarpos = sanitizepos(avatarpos);
    if (bannerpos) user.bannerpos = sanitizepos(bannerpos);
    if (flair && isadmin(user.role)) user.flair = sanitizeflair(flair);
    if (typeof signedinbanner === "boolean") user.signedinbanner = signedinbanner;
    if (typeof rolegradient === "boolean") user.rolegradient = rolegradient;
    if (typeof anonymous === "boolean") {
      user.anonymous = anonymous;
      if (anonymous && !user.anonname) user.anonname = "anon-" + crypto.randomBytes(3).toString("hex");
    }
    if (typeof showEmail === "boolean") user.showEmail = showEmail;
    // if (typeof allowuserdata === "boolean") user.allowuserdata = allowuserdata;
    await user.save();
    res.status(201).json({
      message: "Update successful",
      user: user.pack(true)
    });
  } catch (error) {
    res.status(400).json({
      message: "An error occurred",
      error: error.message
    });
  };
};

exports.verifybadge = async (req, res) => {
  const { id, value } = req.body;
  if (!id) return res.status(400).json({ message: 'User id not present' });
  try {
    const user = await Users.findById(id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    user.verifiedbadge = !!value;
    await user.save();
    res.status(200).json({ message: 'Blue-check verification updated', user: user.pack(true) });
  } catch (error) {
    res.status(500).json({ message: 'Error updating verification', error: error.message });
  }
};

exports.updateRole = async (req, res) => {
  const { role, id } = req.body;
  if (!role || !id) return res.status(400).json({ message: 'Role or Id not present' });

  try {
    const user = await Users.findById(id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    user.role = role;
    await user.save();

    res.status(200).json({ message: 'Role updated successfully', user: user.pack(true) });
  } catch (error) {
    res.status(500).json({ message: 'Error updating role', error: error.message });
  }
};

async function cleanDeleteUser(res, user) {
  for (const id of user.favorites) {
    const p = await Projects.findById(id);
    if (p) {
      p.score--;
      await p.save();
    }
  }
  const socialCircle = new Set(user.followers.concat(user.following)).keys();
  for (let individual of socialCircle) {
    const i = await Users.findById(individual);
    if (i) {
      let followingIndex = i.following.indexOf(user.id);
      let followerIndex = i.followers.indexOf(user.id);
      if (followingIndex > -1) { i.following.splice(followingIndex, 1) }
      if (followerIndex > -1) { i.followers.splice(followerIndex, 1) }
      await i.save();
    }
  }

  const AuthIdentity = require("../../Database/model/AuthIdentity");
  await AuthIdentity.deleteMany({ userId: user._id });
  await Users.deleteOne({ _id: user._id });
  //await user.remove();
  res.status(200).json({ message: 'User successfully deleted', user: user.pack(true) });
}

exports.deleteSelf = async (req, res, next) => {
  const { confirmationPswd } = req.body;
  const userId = res.locals.userToken?.id;

  try {
    const user = await Users.findById(userId);
    if (!user) return res.status(404).json({
      message: "User not found",
    });

    if (!user.password) return res.status(400).json({
      message: "Set a password before deleting an OAuth-only account.",
    });
    const isMatch = await bcrypt.compare(confirmationPswd, user.password);
    if (!isMatch) return res.status(400).json({
      message: "Confirmation password is incorrect",
    });

    res.cookie("jwt", "", { maxAge: "1" });
    await cleanDeleteUser(res, user);
  } catch (error) {
    res.status(400).json({ message: "An error occurred", error: error.message })
  }
};

exports.deleteUser = async (req, res) => {
  const { id } = req.body;
  if (!id) return res.status(400).json({ message: 'User ID not present' });

  try {
    const user = await Users.findById(id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    await cleanDeleteUser(res, user);
  } catch (error) {
    res.status(500).json({ message: 'Error deleting user', error: error.message });
  }
};

exports.listUsers = async (req, res, next) => {
  try {
    var search = {};
    if (req.query.role) search.role = String(req.query.role);
    var users = await Users.find(search);
    const list = users.map(e => e.pack());
    res.status(200).json({ user: list });
  } catch (err) {
    res.status(401).json({ message: "Not successful", error: err.message });
  }
};

exports.check = async (req, res, next) => {
  try {
    if (!res.locals.userToken) return res.status(200).json({ auth: false });
    const uid = res.locals.userToken.id;
    var user = await Users.findOne({ _id: uid });
    if (!user) return res.status(404).json({
      message: "Fetch not successful",
      error: "User not found",
    });
    user = user.pack(true);
    res.status(200).json({ auth: true, user });
  } catch (err) {
    res.status(401).json({ message: "Not successful", error: err.message });
    console.log(err.message);
  }
};

async function getUser(req) {
  const username = req.query.username;
  const uid = req.query.id;
  if ((uid && username) || (!uid && !username)) return false;
  if (username) return await Users.findOne({ username: String(username) });
  if (uid) return await Users.findOne({ _id: String(uid) });
  return false;
}

exports.userdata = async (req, res, next) => {
  try {
    var user = await getUser(req);
    const byname = req.query.username ? String(req.query.username) : null;
    if (!user && byname) {
      const anonuser = await Users.findOne({ anonname: byname });
      if (anonuser) return res.status(200).json(anonuser.anonpack());
    }
    if (!user) return res.status(404).json({
      message: "Fetch not successful",
      error: "User not found",
    });
    res.status(200).json(user.pack());
  } catch (err) {
    res.status(401).json({ message: "Not successful", error: err.message });
    console.log(err.message);
  }
};

exports.changePassword = async (req, res, next) => {
  const { currentPassword, newPassword } = req.body;
  const userId = res.locals.userToken?.id;

  if (!userId || !newPassword) return res.status(400).json({
    message: "User ID and new password are required",
  });

  if (newPassword.length < 8) return res.status(400).json({
    message: "New password should be at least 8 characters long",
  });

  try {
    const user = await Users.findById(userId);
    if (!user) return res.status(404).json({
      message: "User not found",
    });

    if (user.password) {
      if (!currentPassword) return res.status(400).json({
        message: "Current password is required",
      });
      const isMatch = await bcrypt.compare(currentPassword, user.password);
      if (!isMatch) return res.status(400).json({
        message: "Current password is incorrect",
      });
    }

    const hash = await bcrypt.hash(newPassword, 10);
    user.password = hash;
    await user.save();

    res.status(200).json({
      message: "Password successfully changed",
    });
  } catch (error) {
    res.status(400).json({
      message: "An error occurred",
      error: error.message,
    });
  }
};

exports.follow = async (req, res, next) => {
  try {
    var user = await getUser(req);
    if (!user) return res.status(404).json({
      message: "Fetch not successful",
      error: "User not found",
    });
    const uid = String(user._id);
    const sid = String(res.locals.userToken.id);
    if (uid === sid) return res.status(404).json({
      message: "Follow not successful",
      error: "You cannot follow yourself",
    });
    var self = await Users.findOne({ _id: sid });
    if (!self) return res.status(404).json({
      message: "Fetch not successful",
      error: "Self not found",
    });
    var uinc = user.followers.includes(sid);
    var sinc = self.following.includes(uid);
    if (uinc && sinc) return res.status(400).json({
      message: "Invalid",
      error: "Already following user",
    });
    if (!uinc) user.followers.push(sid);
    if (!sinc) self.following.push(uid);
    user.notify(self.username + " started following you!", "", "/user/" + self.username, sid, self.username);
    await Promise.all([user.save(), self.save()]);
    res.status(201).json({
      message: "Follow successful",
      user: self.pack(true)
    });
  } catch (error) {
    res.status(400).json({
      message: "An error occurred",
      error: error.message
    });
  };
};

exports.unfollow = async (req, res, next) => {
  try {
    var user = await getUser(req);
    if (!user) return res.status(404).json({
      message: "Fetch not successful",
      error: "User not found",
    });
    const uid = String(user._id);
    const sid = String(res.locals.userToken.id);
    var self = await Users.findOne({ _id: sid });
    if (!self) return res.status(404).json({
      message: "Fetch not successful",
      error: "Self not found",
    });
    var uindex = user.followers.indexOf(sid);
    var sindex = self.following.indexOf(uid);
    if (uindex === -1 && sindex === -1) return res.status(400).json({
      message: "Invalid",
      error: "Not following user",
    });
    if (uindex !== -1) user.followers.splice(uindex, 1);
    if (sindex !== -1) self.following.splice(sindex, 1);
    await Promise.all([user.save(), self.save()]);
    res.status(201).json({
      message: "Unfollow successful",
      user: self.pack(true)
    });
  } catch (error) {
    res.status(400).json({
      message: "An error occurred",
      error: error.message
    });
  };
};

exports.openNotification = async (req, res) => {
  var { index } = req.params;
  try {
    const uid = res.locals.userToken.id;
    var user = await Users.findOne({ _id: uid });
    if (!user) return res.status(404).json({
      message: "Not successful",
      error: "User not found",
    });
    var notif = user.notifications[index];
    if (!notif) return res.status(404).json({
      message: "Not successful",
      error: "Notification not found",
    });
    user.notifications.splice(index, 1);
    await user.save();
    res.redirect(notif.link);
  } catch (err) {
    res.status(401).json({ message: "Not successful", error: err.message });
    console.log(err.message);
  }
};
