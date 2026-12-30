const mongoose = require('mongoose');

const STATUSES = ['pending', 'in-progress', 'completed'];
const TYPES = ['todo', 'avoid'];
const PRIORITIES = ['low', 'medium', 'high'];

// Allowed status transitions in one constant for easy explanation
const ALLOWED_TRANSITIONS = {
  pending: ['in-progress'],
  'in-progress': ['completed', 'pending'],
  completed: ['pending'],
};

const subtaskSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      required: [true, 'subtask text is required'],
      trim: true,
      maxlength: [200, 'subtask must be at most 200 characters'],
    },
    done: {
      type: Boolean,
      default: false,
    },
  },
  { _id: true }
);

const checkInEntrySchema = new mongoose.Schema(
  {
    date: { type: String, required: true },
    result: { type: String, enum: ['resisted', 'slipped'], required: true },
  },
  { _id: false }
);

const taskSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'title is required'],
      trim: true,
      minlength: [3, 'title must be at least 3 characters'],
      maxlength: [100, 'title must be at most 100 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, 'description must be at most 500 characters'],
      default: '',
    },
    type: {
      type: String,
      enum: { values: TYPES, message: 'type must be one of: ' + TYPES.join(', ') },
      default: 'todo',
    },
    status: {
      type: String,
      enum: { values: STATUSES, message: 'status must be one of: ' + STATUSES.join(', ') },
      default: 'pending',
    },
    priority: {
      type: String,
      enum: { values: PRIORITIES, message: 'priority must be one of: ' + PRIORITIES.join(', ') },
      default: 'medium',
    },
    category: {
      type: String,
      trim: true,
      maxlength: [40, 'category must be at most 40 characters'],
      default: 'General',
    },
    tags: {
      type: [String],
      default: [],
    },
    dueDate: {
      type: Date,
    },
    subtasks: {
      type: [subtaskSchema],
      default: [],
    },
    streak: {
      current: { type: Number, default: 0 },
      best: { type: Number, default: 0 },
      lastCheckIn: { type: String, default: null },
      history: { type: [checkInEntrySchema], default: [] },
    },
    completedAt: {
      type: Date,
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Task', taskSchema);
module.exports.STATUSES = STATUSES;
module.exports.TYPES = TYPES;
module.exports.PRIORITIES = PRIORITIES;
module.exports.ALLOWED_TRANSITIONS = ALLOWED_TRANSITIONS;
