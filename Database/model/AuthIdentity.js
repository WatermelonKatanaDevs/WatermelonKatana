const Mongoose = require("mongoose");

const AuthIdentitySchema = new Mongoose.Schema({
  userId: {
    type: Mongoose.Schema.Types.ObjectId,
    ref: "user",
    required: true,
  },
  provider: {
    type: String,
    enum: ["github", "google", "microsoft"],
    required: true,
  },
  providerUserId: {
    type: String,
    required: true,
  },
  email: {
    type: String,
    default: "",
    maxlength: 500,
  },
  emailVerified: {
    type: Boolean,
    default: false,
  },
  displayName: {
    type: String,
    default: "",
    maxlength: 200,
  },
  linkedAt: {
    type: Number,
    default: Date.now,
  },
});

AuthIdentitySchema.index({ provider: 1, providerUserId: 1 }, { unique: true });
AuthIdentitySchema.index({ userId: 1, provider: 1 }, { unique: true });

module.exports = Mongoose.model("authidentity", AuthIdentitySchema);
