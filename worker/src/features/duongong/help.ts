// /help and the reply for commands no feature owns (AC-DUONGONG-02, AC-DUONGONG-10).
import type { BotContext } from '../ghichi/draft'
import type { TgMessage } from '../telegram/types'

export const HELP_TEXT = [
  'Ghi chi: nhắn số tiền kèm nội dung, ví dụ "rau 30k" hoặc "xăng 50k ck".',
  '',
  'Xem nhanh:',
  '/homnay - chi tiêu hôm nay',
  '/tuan - tuần này',
  '/thang [MM/YYYY] - tháng này hoặc tháng chọn',
  '/cuatoi - khoản tôi chi tháng này',
  '/tim <từ khoá> - tìm giao dịch',
  '',
  'Sửa, xoá:',
  '/sua <mã> 70k - sửa số tiền',
  '/hoantac <mã> - khôi phục giao dịch đã xoá (trong 30 ngày)',
  '/lichsu <mã> - lịch sử thay đổi',
  '',
  'Thu nhập, hạn mức, cố định:',
  '/sodu - số dư quỹ (/sodu dauky <số tiền> <dd/mm/yyyy> để đặt đầu kỳ)',
  '/hanmuc - xem hạn mức (/hanmuc di cho 3tr để đặt)',
  '/codinh - khoản chi cố định hằng tháng',
  '',
  '/baocao - link báo cáo web',
  '/help - danh sách lệnh',
].join('\n')

/** Command word with any @botname suffix removed ('/help@x args' -> '/help'). */
export function commandWord(text: string): string {
  return (text.trim().split(/\s+/)[0] ?? '').toLowerCase().replace(/@\S*$/, '')
}

/** Answers /help; any other command reaching here is unknown. Always handles the message. */
export async function handleFallbackCommand(ctx: BotContext, msg: TgMessage): Promise<void> {
  const command = commandWord(msg.text ?? '')
  if (command === '/help') await ctx.tg.send(HELP_TEXT)
  else await ctx.tg.send(`Không có lệnh ${command}. Gõ /help để xem danh sách lệnh.`)
}
