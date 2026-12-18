// Minimal Telegram Bot API client. Never logs message text, amounts, names or user ids (AC-DUONGONG-09).

export interface InlineButton {
  text: string
  callback_data: string
}
export type Keyboard = InlineButton[][]

export class Telegram {
  /** Telegram chat ids are integers (groups are negative); GROUP_CHAT_ID comes from config as text. */
  private readonly chat: number | string

  constructor(
    private readonly token: string,
    chatId: string,
  ) {
    this.chat = /^-?\d+$/.test(chatId) ? Number(chatId) : chatId
  }

  private async call<T>(method: string, params: Record<string, unknown>): Promise<T | null> {
    const res = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
    })
    if (!res.ok) {
      console.error('telegram', method, res.status)
      return null
    }
    const body = (await res.json()) as { ok: boolean; result?: T }
    return body.ok ? (body.result ?? null) : null
  }

  /** Returns the new message id, or null when Telegram refused. */
  async send(
    text: string,
    keyboard?: Keyboard,
    replyTo?: number,
    parseMode?: 'HTML',
  ): Promise<number | null> {
    const result = await this.call<{ message_id: number }>('sendMessage', {
      chat_id: this.chat,
      text,
      ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
      ...(replyTo ? { reply_to_message_id: replyTo } : {}),
      ...(parseMode ? { parse_mode: parseMode } : {}),
    })
    return result?.message_id ?? null
  }

  async edit(messageId: number, text: string, keyboard: Keyboard = []): Promise<void> {
    await this.call('editMessageText', {
      chat_id: this.chat,
      message_id: messageId,
      text,
      reply_markup: { inline_keyboard: keyboard },
    })
  }

  async answer(callbackQueryId: string, text?: string): Promise<void> {
    await this.call('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    })
  }
}
