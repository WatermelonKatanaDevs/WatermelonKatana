const Users = require("../../Database/model/Users");
const Profanity = require("../../util/js/censored");
const { isadmin } = require("../../util/js/roles");
const { checkFormToken } = require("../../Middleware/auth");
const entriesPerPage = 30;

function interpretBool(obj, name, str) {
  if (str == "0" || str == "false") obj[name] = false;
  if (str == "1" || str == "true") obj[name] = true;
}

function anonify(user, adminOverride) {
  return !user.anonymous ? user:
    adminOverride ? Object.assign(user, { username: user.username + " (Anonymous)" }):
      { username: user.anonname, id: "(Anonymous)" }
}

module.exports = class {
  constructor(model, name) {
    this.model = model;
    this.name = name;
  }

  route(router, userAuth, adminAuth, checkAuth) {
    router.route("/publish").post(userAuth, checkFormToken, this.publish.bind(this));
    router.route("/list").get(checkAuth, this.list.bind(this));
    router.route("/search").get(checkAuth, this.search.bind(this));
    router.route("/data/:id").get(checkAuth, this.data.bind(this));
    router.route("/update/:id").put(userAuth, this.update.bind(this));
    router.route("/delete/:id").delete(userAuth, this.delete.bind(this));
    router.route("/delete/:id").get(userAuth, this.delete.bind(this));
    router.route("/feature/:id").get(adminAuth, this.feature.bind(this));
    router.route("/unfeature/:id").get(adminAuth, this.unfeature.bind(this));
    router.route("/hide/:id").get(adminAuth, this.hide.bind(this));
    router.route("/unhide/:id").get(adminAuth, this.unhide.bind(this));
    router.route("/comment/:id").post(userAuth, checkFormToken, this.comment.bind(this));
    router.route("/comment/:id/edit").put(userAuth, this.editComment.bind(this));
    router.route("/comment/:id/delete").delete(userAuth, this.deleteComment.bind(this));
    router.route("/comment/:id/upvote").get(userAuth, this.upvoteComment.bind(this));
    router.route("/comment/:id/downvote").get(userAuth, this.downvoteComment.bind(this));
  }


  notifyUserMentions(message, user, content, link) {
    return Promise.all([...new Set(message.match(/(?<=@)[^\s]+/g))].map(async function (name) {
      var mention = await Users.findOne({$or: [{username: name }, {anonname: name}]});
      if (!mention) { return }
      user = anonify(user, isadmin(mention.role));
      mention.notify(user.username + " mentioned you!", content, link, user.id, user.username);
      await mention.save();
    }));
  }

  notifyUserFollowers(title, user, content, link) {
    if (user.anonymous) { return }
    return Promise.all(user.followers.map(async function (fid) {
      var follower = await Users.findOne({ _id: fid });
      if (!follower) { return }
      follower.notify(title, content, link, user._id, user.username);
      await follower.save();
    }));
  }

  async publish(req, res, next) {
    var { title, content, tags, mature, hidden, privateRecipients } = req.body;
    console.log(title, content);
    try {
      const uid = res.locals.userToken.id;
      const user = await Users.findOne({ _id: uid });
      if (!user) return res.status(404).json({
        message: "Post not successfully published",
        error: "User not found",
      });
      const post = await this.model.create({
        title,
        content,
        tags,
        mature,
        hidden,
        privateRecipients,
        postedAt: Date.now(),
        activeAt: Date.now(),
        posterId: user.id,
        poster: user.username, //convert to ref eventually
        anon: !!user.anonymous,
      });
      await this.notifyUserFollowers(user.username + " posted a discussion", user, title, "/forum/post/" + post._id);
      await this.notifyUserMentions(content, user, title, "/forum/post/" + post._id);
      console.log(post);
      res.locals.clearCookie();
      res.status(201).json({
        message: "Post successfully published",
        id: post._id,
        title: post.title,
      });
      console.log("done!");
    } catch (error) {
      res.locals.clearCookie();
      res.status(400).json({
        message: "Post not successfully published",
        error: error.message,
      });
      console.log(error.message);
    }
  }

  async update(req, res, next) {
    var { title, content, tags, mature, hidden, privateRecipients } = req.body;
    console.log(title, content);
    try {
      const pid = req.params.id;
      const post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      const user = res.locals.userToken;
      if (post.posterId !== user.id && !isadmin(user.role)) return res.status(403).json({
        message: "Not Authorized. You do not own this post",
      });
      post.title = title;
      post.content = content;
      post.tags = tags;
      post.mature = mature;
      post.hidden = hidden;
      post.privateRecipients = privateRecipients;
      post.activeAt = Date.now();
      // post.viewers = [];
      await post.save();
      res.status(201).json({
        message: "Post successfully updated",
        id: post._id,
        title: post.title,
      });
      console.log("done!");
    } catch (error) {
      res.status(400).json({
        message: "Post not successfully updated",
        error: error.message,
      });
      console.log(error.message);
    }
  };

  async entriesLength(filter) {
    try {
      return await this.model.countDocuments(filter);
    } catch (error) {
      return 0;
    }
  }

  async delete(req, res, next) {
    try {
      const pid = req.params.id;
      const post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      const user = res.locals.userToken;
      if (post.posterId !== user.id && !isadmin(user.role)) return res.status(403).json({
        message: "Not Authorized. You do not own this post",
      });
      await this.model.deleteOne({ _id: pid });
      console.log("deleted " + pid);
      res.status(201).json({
        message: "Post successfully deleted",
        id: post._id,
        title: post.title,
      });
      console.log("done!");
    } catch (error) {
      res.status(400).json({
        message: "Post not successfully deleted",
        error: error.message,
      });
      console.log(error.message);
    }
  };

  async censor(data, res) {
    const dataIsArray = data instanceof Array;
    if (res.locals.userToken) {
      const uid = res.locals.userToken.id;
      var user = await Users.findOne({ _id: uid });
      if (user && user.mature) return dataIsArray ? data : JSON.parse(JSON.stringify(data));
    }
    var entries = [].concat(data);
    var censoredData = [].concat(JSON.parse(Profanity.censorText(JSON.stringify(data))));
    for (var i = 0; i < censoredData.length; i++) {
      censoredData[i].link = entries[i].link;
      censoredData[i].thumbnail = entries[i].thumbnail;
      censoredData[i].id = entries[i].id;
      censoredData[i].posterId = entries[i].posterId;
    }
    return dataIsArray ? censoredData : censoredData[0];
  }

  async maskanon(data, res) {
    const admin = isadmin(res.locals.userToken?.role);
    const viewerid = res.locals.userToken?.id ? res.locals.userToken.id : null;
    var entries = [].concat(data);
    var ids = new Set();
    for (const e of entries) {
      if (e && e.posterId) ids.add(e.posterId);
      if (e && e.comments instanceof Array) for (const c of e.comments) if (c && c.posterId) ids.add(c.posterId);
    }
    if (ids.size === 0) return data;
    var users = await Users.find({ _id: { $in: [...ids] } }, { anonname: 1, avatar: 1, avatarpos: 1 }).lean();
    var userMap = {};
    for (const u of users) userMap[u._id] = u;
    var resolve = (obj) => {
      if (!obj?.posterId) { return }
      var u = userMap[obj.posterId];
      if (!admin && obj.anon) {
        obj.poster = (u && u.anonname) || ("anon-" + obj.posterId.slice(-4));
        obj.authoravatar = "/images/anon_pfp.png";
        obj.authorpos = { x: 50, y: 50, zoom: 100 };
        obj.posterId = viewerid !== obj.posterId ? "anon-" + obj.posterId.slice(-8) : viewerid;
      } else {
        obj.authoravatar = (u && u.avatar) || "/images/default_pfp.png";
        obj.authorpos = (u && u.avatarpos) || { x: 50, y: 50, zoom: 100 };
      }
      return obj;
    };
    for (const e of entries) {
      resolve(e);
      if (e && e.comments instanceof Array) e.comments = e.comments.map(c => { return resolve(c) });
    }
    return data instanceof Array ? entries : entries[0];
  }

  async list(req, res, next) {
    try {
      const { poster, platform, postedBefore, postedAfter, includeTags, excludeTags, featured, randomEntryAction, page, total, sort, showMature, showHidden, showRecent, recipient, customQuery, noclient } = req.query;
      var search = { hidden: false };
      let uid = res.locals.userToken?.id;
      let viewer = uid ? await Users.findOne({ _id: String(uid) }) : null;
      if (poster) search.poster = String(poster);
      if (platform) search.platform = String(platform);
      interpretBool(search, "featured", featured);
      if (showMature == "false" || showMature == "0" || !viewer || !viewer.mature) search.mature = false;
      if ((showHidden == "true" || showHidden == "1") && viewer && (isadmin(viewer.role) || (poster && String(poster) === viewer.username))) delete search.hidden;
      if (poster && !(viewer && isadmin(viewer.role)) && !(viewer && String(poster) === viewer.username)) search.anon = { $ne: true };
      // work out recipient search later
      if (postedBefore || postedAfter) {
        search.postedAt = {};
        if (postedBefore) search.postedAt.$lte = Number(postedBefore);
        if (postedAfter) search.postedAt.$gte = Number(postedAfter);
      }
      if (includeTags) {
        search.tags = { $all: String(includeTags).split("+") };
      }
      if (excludeTags) {
        const excludetagslist = String(excludeTags).split("+");
        search.$nor = [];
        for (var i = 0; i < excludetagslist.length; i++) {
          search.$nor.push({ tags: excludetagslist[i] });
        }
      }
      var list = [], length = parseInt(total);
      if (showRecent > 0 || typeof sort === "string" || page > 0 || randomEntryAction) {
        var sortby = {}, limitby = showRecent, skipby = 0;
        switch (sort) {
          case "active": sortby = { activeAt: -1, views: -1 }; break;
          case "latest": sortby = { postedAt: -1 }; break;
          case "oldest": sortby = { postedAt: 1 }; break;
          case "score": sortby = { [sort]: -1, views: -1, postedAt: -1 }; break;
          case "views": sortby = { [sort]: -1, score: -1, postedAt: -1 }; break;
          case "plays": sortby = { [sort]: -1, score: -1, views: -1, postedAt: -1 }; break;
          default:
            sortby = limitby > 0 && typeof sort !== "string"
              ? (this.name === "posts" ? { featured: -1, activeAt: -1 } : { postedAt: -1 })
              : (this.name === "posts" ? { featured: -1, activeAt: -1 } : { score: -1, views: -1, postedAt: -1 });
            break;
        }
        if (!Number.isSafeInteger(parseInt(length)) && !limitby && !featured && page || randomEntryAction) {
          length = await this.entriesLength(search);
        }
        if (Number.isSafeInteger(parseInt(page))) {
          skipby = (page - 1) * entriesPerPage;
          limitby = entriesPerPage;
        } else if (randomEntryAction) {
          skipby = Math.floor(Math.random() * length);
          limitby = 1;
        }
        list = await this.model.find(search).skip(skipby).sort(sortby).limit(limitby);
      } else {
        list = await this.model.find(search);
      }
      list = list.map(e => e.pack());
      list = await this.censor(list, res);
      list = await this.maskanon(list, res);
      if (noclient == "1" || noclient == "true") {
        list = JSON.parse(JSON.stringify(list).replace(/\</g, "&lt;").replace(/\>/g, "&gt;"));
        var content = `<head><link rel="stylesheet" type="text/css" href="/styles/style.css"></head><body>`;
        for (let entry of list) {
          if (this.name === "posts") {
            content += `<div style="display: flex; flex-wrap: wrap; width:98vw">
              <a class="post-panel" style="width: 48vw" href="/forum/discussion/${entry.id}">
                <div class="entry-top">
                  <h2>${entry.title}</h2> 
                  <p style="display: inline;">${entry.content}
                  <br>
                By: <object><a href="/user/${entry.poster}"><i>${entry.poster}</i></a></object> | Views: ${entry.views} | Active ${entry.activeAt}</p>
                <div class="forum-tags">${entry.tags.join(", ")}</div>
                </div>
              </a>`;
          } else {
            content += `<div style="display: flex; flex-wrap: wrap; width:98vw">
              <a class="project-panel" style="width: 48vw" href="/project/${entry.id}">
                <div class="thumbnail-border">
                <img class="project-thumbnail" src="${entry.thumbnail || "/images/blank_project.png"}" alt="No Image">
                  <div class="panel-overlay">
                    <div>Score: ${entry.score} Views: ${entry.views}</div>
                    <div>${entry.tags.join(", ")}</div>
                  </div>
                </div>
                <div class="project-link">${entry.title}</div>
                <div>By: <object><a href="/user/${entry.poster}"><i>${entry.poster}</i></a></object></div>
              </a>`
          };
          content += `<details style="width: 48vw">
          <summary> Comments: </summary>`;
          for (let comment of entry.comments) {
            content += `<p> <b>${comment.poster}</b>: ${comment.content} <upvotes: ${comment.upvotes.length}>`;
          }
          content += "</details></div>";
        }
        content += "</body>";
        res.status(200).send(content);
      } else if (randomEntryAction === 'redirect') {
        res.redirect("/project/" + list[0].id);
      } else {
        res.status(200).json({
          [this.name]: list,
          length: length || list.length
        });
      }
    } catch (err) {
      res.status(401).json({ message: "Not successful", error: err.message });
      console.log(err.message);
    }
  };

  async search(req, res, next) {
    try {
      const { query, page, total, showMature, showHidden } = req.query;
      var search = { hidden: false, $text: { $search: String(query) } };
      var skipby = 0, length = parseInt(total), uid = res.locals.userToken?.id;
      var viewer = uid ? await Users.findOne({ _id: String(uid) }) : null;
      if (showMature == "false" || showMature == "0" || !viewer || !viewer.mature) search.mature = false;
      if ((showHidden == "true" || showHidden == "1") && viewer && isadmin(viewer.role)) delete search.hidden;
      if (!Number.isSafeInteger(parseInt(length))) {
        length = await this.entriesLength(search);
      }
      skipby = ((page || 1) - 1) * entriesPerPage;
      var list = await this.model.find(
        search,
        { relevance: { $meta: "textScore" } }
      ).skip(skipby).sort({ relevance: { $meta: "textScore" } }).limit(entriesPerPage);
      list = list.map(e => {
        var c = e.pack();
        c.relevance = e.relevance;
        return c;
      });
      list = await this.censor(list, res);
      list = await this.maskanon(list, res);
      res.status(200).json({
        [this.name]: list,
        length: length
      });
    } catch (err) {
      res.status(401).json({ message: "Not successful", error: err.message });
      console.log(err.message);
    }
  };

  async data(req, res, next) {
    try {
      const pid = req.params.id;
      if (pid === "undefined") return res.status(400).json({ message: "Missing Project ID" });
      var post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      const uid = res.locals.userToken?.id;
      const viewer = uid ? await Users.findOne({ _id: String(uid) }) : null;
      const isowner = uid && (post.posterId === uid || isadmin(viewer?.role));
      if (post.hidden && !isowner) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      if (post.mature && !isowner && !viewer?.mature) return res.status(403).json({
        message: "Not authorized",
        error: "Mature content",
      });
      if (post.privateRecipients && post.privateRecipients.length > 0 && !isowner && !(uid && post.privateRecipients.includes(uid))) return res.status(403).json({
        message: "Not authorized",
        error: "Private content",
      });
      var data = await this.censor(post.pack(), res);
      data = await this.maskanon(data, res);
      res.status(200).json(data);
    } catch (err) {
      res.status(401).json({ message: "Not successful", error: err.message });
      console.log(err.message);
    }
  };

  async feature(req, res, next) {
    try {
      const pid = req.params.id;
      const post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      post.featured = true;
      await post.save();
      res.status(201).json({
        message: "Post successfully updated",
        id: post._id,
        title: post.title,
      });
      console.log("done!");
    } catch (error) {
      res.status(400).json({
        message: "Post not successfully updated",
        error: error.message,
      });
      console.log(error.message);
    }
  };

  async unfeature(req, res, next) {
    try {
      const pid = req.params.id;
      const post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      post.featured = false;
      await post.save();
      res.status(201).json({
        message: "Post successfully updated",
        id: post._id,
        title: post.title,
      });
      console.log("done!");
    } catch (error) {
      res.status(400).json({
        message: "Post not successfully updated",
        error: error.message,
      });
      console.log(error.message);
    }
  };

  async hide(req, res, next) {
    try {
      const pid = req.params.id;
      const post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      post.hidden = true;
      await post.save();
      res.status(201).json({
        message: "Post successfully hidden",
        id: post._id,
        title: post.title,
      });
    } catch (error) {
      res.status(400).json({
        message: "Post not successfully hidden",
        error: error.message,
      });
      console.log(error.message);
    }
  };

  async unhide(req, res, next) {
    try {
      const pid = req.params.id;
      const post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      post.hidden = false;
      await post.save();
      res.status(201).json({
        message: "Post successfully unhidden",
        id: post._id,
        title: post.title,
      });
    } catch (error) {
      res.status(400).json({
        message: "Post not successfully unhidden",
        error: error.message,
      });
      console.log(error.message);
    }
  };

  async comment(req, res, next) {
    var { content } = req.body;
    try {
      const pid = req.params.id;
      const post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      const uid = res.locals.userToken.id;
      const user = await Users.findOne({ _id: uid });
      if (!user) return res.status(404).json({
        message: "Fetch not successful",
        error: "User not found",
      });
      post.activeAt = Date.now();
      // post.viewers = [];
      post.comments.push({
        content,
        rating: 0,
        poster: user.username,
        posterId: user.id,
        postedAt: Date.now(),
        anon: !!user.anonymous,
      });
      await post.save();
      var link = this.name === "posts" ? "/forum/discussion/" + post._id : "/project/" + post._id;
      await this.notifyUserFollowers(user.username + " commented", user, post.title, link);
      await this.notifyUserMentions(content, user, post.title, link);
      const owner = await Users.findOne({_id: post.posterId });
      if (!owner) return res.status(404).json({
        message: "Fetch not successful",
        error: "Owner not found",
      });
      var type = this.name === "posts" ? "discussion" : "project";
      if (owner.id !== user.id) {
        user = anonify(user);
        console.log(user.username + " commented on your " + type, post.name, link, user.id, user.username);
        owner.notify(user.username + " commented on your " + type, post.name, link, user.id, user.username);
      }
      console.log(`Owner: ${owner.username} #${owner.id} / Poster: ${user.username} #${user.id} / Notify Owner? ${(owner.id !== user.id)}\nNotifications:${owner.notifications.join(",")}`)
      await owner.save();
      res.locals.clearCookie();
      res.status(201).json({
        message: "Post successfully updated",
        id: post._id,
        title: post.title,
      });
      console.log("done!");
    } catch (error) {
      res.locals.clearCookie();
      res.status(400).json({
        message: "Post not successfully updated",
        error: error.message,
      });
      console.log(error.message);
    }
  };

  async deleteComment(req, res, next) {
    var { index } = req.body;
    console.log(index);
    try {
      const pid = req.params.id;
      const post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      const uid = res.locals.userToken.id;
      const user = await Users.findOne({ _id: uid });
      if (!user) return res.status(404).json({
        message: "Fetch not successful",
        error: "User not found",
      });
      var comment = post.comments[index];
      if (user.id !== comment.posterId && !isadmin(user.role)) return res.status(404).json({
        message: "Delete not successful",
        error: "User does not own comment",
      });
      post.comments.splice(index, 1);
      await post.save();
      res.status(201).json({
        message: "Post successfully updated",
        id: post._id,
        title: post.title,
      });
      console.log("done!");
    } catch (error) {
      res.status(400).json({
        message: "Post not successfully updated",
        error: error.message,
      });
      console.log(error.message);
    }
  };

  async editComment(req, res, next) {
    var { content, index } = req.body;
    console.log(content, index);
    try {
      const pid = req.params.id;
      const post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      const uid = res.locals.userToken.id;
      var comment = post.comments[index];
      if (uid !== comment.posterId) return res.status(404).json({
        message: "Edit not successful",
        error: "User does not own comment",
      });
      post.activeAt = Date.now();
      // post.viewers = [];
      comment.content = content;
      await post.save();
      res.status(201).json({
        message: "Post successfully updated",
        id: post._id,
        title: post.title,
      });
      console.log("done!");
    } catch (error) {
      res.status(400).json({
        message: "Post not successfully updated",
        error: error.message,
      });
      console.log(error.message);
    }
  };

  async upvoteComment(req, res, next) {
    var { index } = req.query;
    console.log("upvote", index);
    try {
      const pid = req.params.id;
      const post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      const uid = res.locals.userToken.id;
      var comment = index === "main" ? post : post.comments[index];
      if (comment.upvotes.includes(uid)) return res.status(404).json({
        message: "Upvote not successful",
        error: "Already upvoted",
      });
      comment.upvotes.push(uid);
      await post.save();
      res.status(201).json({
        message: "Post successfully updated",
        id: post._id,
        title: post.title,
      });
      console.log("done!");
    } catch (error) {
      res.status(400).json({
        message: "Post not successfully updated",
        error: error.message,
      });
      console.log(error.message);
    }
  };

  async downvoteComment(req, res, next) {
    var { index } = req.query;
    console.log("downvote", index);
    try {
      const pid = req.params.id;
      const post = await this.model.findOne({ _id: pid });
      if (!post) return res.status(404).json({
        message: "Fetch not successful",
        error: "Post not found",
      });
      const uid = res.locals.userToken.id;
      var comment = index === "main" ? post : post.comments[index];
      var voteindex = comment.upvotes.indexOf(uid);
      if (voteindex < 0) return res.status(404).json({
        message: "Downvote not successful",
        error: "Not upvoted",
      });
      comment.upvotes.splice(voteindex, 1);
      await post.save();
      res.status(201).json({
        message: "Post successfully updated",
        id: post._id,
        title: post.title,
      });
      console.log("done!");
    } catch (error) {
      res.status(400).json({
        message: "Post not successfully updated",
        error: error.message,
      });
      console.log(error.message);
    }
  };


}