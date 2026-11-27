import { boolean, index, integer, pgTable, text, timestamp, unique, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core'

export const players = pgTable('players', {
  id: text('id').primaryKey(),
  inviteCode: text('invite_code').notNull().unique(),
  displayName: text('display_name').notNull(),
  mode: text('mode').notNull(),
  referredBy: text('referred_by').references((): AnyPgColumn => players.id),
  referralRewarded: boolean('referral_rewarded').notNull().default(false),
  bonusDrops: integer('bonus_drops').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('players_referrer_idx').on(table.referredBy)])

export const claims = pgTable('claims', {
  id: uuid('id').defaultRandom().primaryKey(),
  playerId: text('player_id').notNull().references(() => players.id),
  item: text('item').notNull(),
  dailyDate: text('daily_date'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('claims_player_daily').on(table.playerId, table.dailyDate),
  index('claims_player_history_idx').on(table.playerId, table.createdAt),
])
