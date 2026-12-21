import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type { ComponentResult, GradeThreshold, Rubric } from '../lib/types.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  role: text('role').notNull().default('pengawas'), // 'admin' | 'pengawas'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rubrics = pgTable('rubrics', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  category: text('category').notNull().default('Umum'),
  formulaType: text('formula_type').notNull().default('weighted_component'),
  customFormula: text('custom_formula'),
  scaleMax: doublePrecision('scale_max').notNull().default(100),
  passingScore: doublePrecision('passing_score').notNull().default(70),
  gradeThresholds: jsonb('grade_thresholds').$type<GradeThreshold[]>().notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdByUserId: integer('created_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const rubricComponents = pgTable('rubric_components', {
  id: serial('id').primaryKey(),
  rubricId: integer('rubric_id')
    .references(() => rubrics.id, { onDelete: 'cascade' })
    .notNull(),
  code: text('code').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  weight: doublePrecision('weight').notNull().default(0),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const rubricItems = pgTable('rubric_items', {
  id: serial('id').primaryKey(),
  componentId: integer('component_id')
    .references(() => rubricComponents.id, { onDelete: 'cascade' })
    .notNull(),
  rubricId: integer('rubric_id')
    .references(() => rubrics.id, { onDelete: 'cascade' })
    .notNull(),
  code: text('code').notNull(),
  indicator: text('indicator').notNull(),
  guidance: text('guidance').notNull().default(''),
  inputType: text('input_type').notNull().default('scale_1_4'),
  minScore: doublePrecision('min_score').notNull().default(0),
  maxScore: doublePrecision('max_score').notNull().default(4),
  weight: doublePrecision('weight').notNull().default(1),
  isRequired: boolean('is_required').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const submissions = pgTable('submissions', {
  id: serial('id').primaryKey(),
  submissionCode: text('submission_code').notNull().unique(),
  rubricId: integer('rubric_id')
    .references(() => rubrics.id, { onDelete: 'restrict' })
    .notNull(),
  rubricSnapshot: jsonb('rubric_snapshot').$type<Rubric>().notNull(),
  submittedByUserId: integer('submitted_by_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  assessorName: text('assessor_name').notNull(),
  assessorNim: text('assessor_nim').notNull(),
  assessmentDate: text('assessment_date').notNull(), // YYYY-MM-DD
  committeeName: text('committee_name').notNull().default(''),
  scores: jsonb('scores').$type<Record<string, number>>().notNull(),
  itemNotes: jsonb('item_notes').$type<Record<string, string>>().notNull(),
  componentResults: jsonb('component_results').$type<ComponentResult[]>().notNull(),
  rawScore: doublePrecision('raw_score').notNull(),
  finalScore: doublePrecision('final_score').notNull(),
  gradeLabel: text('grade_label').notNull(),
  gradeLetter: text('grade_letter').notNull(),
  passed: boolean('passed').notNull().default(false),
  generalNotes: text('general_notes').notNull().default(''),
  findings: text('findings').notNull().default(''),
  recommendations: text('recommendations').notNull().default(''),
  signatureDataUrl: text('signature_data_url').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const submissionAttachments = pgTable('submission_attachments', {
  id: serial('id').primaryKey(),
  submissionId: integer('submission_id')
    .references(() => submissions.id, { onDelete: 'cascade' })
    .notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSize: integer('file_size').notNull(),
  dataBase64: text('data_base64').notNull(),
  caption: text('caption').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  rubrics: many(rubrics),
  submissions: many(submissions),
}));

export const rubricsRelations = relations(rubrics, ({ one, many }) => ({
  creator: one(users, {
    fields: [rubrics.createdByUserId],
    references: [users.id],
  }),
  components: many(rubricComponents),
  items: many(rubricItems),
  submissions: many(submissions),
}));

export const rubricComponentsRelations = relations(rubricComponents, ({ one, many }) => ({
  rubric: one(rubrics, {
    fields: [rubricComponents.rubricId],
    references: [rubrics.id],
  }),
  items: many(rubricItems),
}));

export const rubricItemsRelations = relations(rubricItems, ({ one }) => ({
  component: one(rubricComponents, {
    fields: [rubricItems.componentId],
    references: [rubricComponents.id],
  }),
  rubric: one(rubrics, {
    fields: [rubricItems.rubricId],
    references: [rubrics.id],
  }),
}));

export const submissionsRelations = relations(submissions, ({ one, many }) => ({
  rubric: one(rubrics, {
    fields: [submissions.rubricId],
    references: [rubrics.id],
  }),
  submittedBy: one(users, {
    fields: [submissions.submittedByUserId],
    references: [users.id],
  }),
  attachments: many(submissionAttachments),
}));

export const submissionAttachmentsRelations = relations(submissionAttachments, ({ one }) => ({
  submission: one(submissions, {
    fields: [submissionAttachments.submissionId],
    references: [submissions.id],
  }),
}));
