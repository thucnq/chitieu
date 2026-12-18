// The subset of Telegram Bot API update objects the bot reads.

export interface TgUser {
  id: number
  is_bot: boolean
}

export interface TgEntity {
  type: string
  offset: number
  length: number
}

export interface TgMessage {
  message_id: number
  chat: { id: number }
  from?: TgUser
  text?: string
  entities?: TgEntity[]
  reply_to_message?: { message_id: number; from?: TgUser; text?: string }
}

export interface TgCallbackQuery {
  id: string
  from: TgUser
  message?: { message_id: number; chat: { id: number } }
  data?: string
}

export interface TgUpdate {
  update_id: number
  message?: TgMessage
  callback_query?: TgCallbackQuery
}
