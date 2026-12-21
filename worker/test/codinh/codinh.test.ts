import { describe, expect, it } from 'vitest'
import {
  AT_0700,
  CODE_RE,
  SYNTAX,
  alerts,
  buttonsOf,
  codinh,
  count,
  db,
  fixedTxns,
  insertTxn,
  json,
  lastOf,
  logs,
  messages,
  occurrences,
  ofMethod,
  pressCb,
  runCron,
  seedBudget,
  seedOcc,
  seedOpening,
  seedTemplate,
  sendText,
  snapshot,
  sodu,
  templates,
  tg,
  useCodinhHarness,
} from './helpers'

const NHA = {
  id: 'tpl-nha',
  code: 'TN5A',
  name: 'Tiền nhà',
  day: 5,
  amount: 5000000,
}
const DIEN = {
  id: 'tpl-dien',
  code: 'TD10',
  name: 'Tiền điện',
  day: 10,
  amount: null,
  category: 'chi_dien_nuoc',
  spender: '1002',
}

/** Seeds the rent template and runs the 07:00 cron of 05/12; returns the occurrence and bot message. */
async function rentCard() {
  await seedTemplate(NHA)
  const calls = await runCron(AT_0700('2026-12-05'))
  const occ = (await occurrences())[0]
  const msg = messages(calls)[0]
  if (!occ || !msg) throw new Error('expected one occurrence and one message')
  return { occ, msg, calls, messageId: msg.resultId ?? 0 }
}

describe('codinh', () => {
  useCodinhHarness()

  it('AC-CODINH-01: thêm hai khoản cố định, mỗi khoản có mã ngắn, mẫu điện amount null, change_log tao, bot xác nhận kèm mã', async () => {
    expect(await templates()).toHaveLength(0)
    const r1 = await codinh('/codinh them Tiền nhà; 5tr; 5; Nhà cửa; ck')
    const r2 = await codinh('/codinh them Tiền điện; thay doi; 10; Điện nước & Internet; vk', 1002)

    const t = await templates()
    expect(t).toHaveLength(2)
    const nha = t.find((x) => x.name === 'Tiền nhà')
    const dien = t.find((x) => x.name === 'Tiền điện')
    expect(nha).toMatchObject({
      category_id: 'chi_nha_cua',
      due_day: 5,
      spender_id: '1001',
      amount: 5000000,
      active: 1,
      version: 1,
      deleted_at: null,
    })
    expect(dien).toMatchObject({
      category_id: 'chi_dien_nuoc',
      due_day: 10,
      spender_id: '1002',
      amount: null,
      active: 1,
    })
    expect(nha?.short_code).toMatch(CODE_RE)
    expect(dien?.short_code).toMatch(CODE_RE)
    expect(nha?.short_code).not.toBe(dien?.short_code)

    expect(r1).toBe(
      `Đã thêm khoản cố định ${nha?.short_code}: Tiền nhà · 5.000.000 ₫ · ngày 5 · Nhà cửa · Chồng`,
    )
    expect(r2).toBe(
      `Đã thêm khoản cố định ${dien?.short_code}: Tiền điện · thay đổi · ngày 10 · Điện nước & Internet · Vợ`,
    )

    const l = await logs()
    expect(l).toHaveLength(2)
    expect(l.every((x) => x.entity === 'fixed_template' && x.action === 'tao')).toBe(true)
    expect(l.find((x) => x.entity_id === nha?.id)).toMatchObject({
      entity_code: nha?.short_code,
      actor_id: '1001',
    })
    expect(l.find((x) => x.entity_id === dien?.id)).toMatchObject({
      entity_code: dien?.short_code,
      actor_id: '1002',
    })
    expect(await count('txn')).toBe(0)
  })

  it('AC-CODINH-02: thêm không hợp lệ trả lỗi kèm cú pháp, D1 không đổi', async () => {
    const bad = [
      '/codinh them Tiền nhà; 5tr; 5; Nhà cửa',
      '/codinh them',
      '/codinh them Tiền nhà; 5tr; 0; Nhà cửa; ck',
      '/codinh them Tiền nhà; 5tr; 32; Nhà cửa; ck',
      '/codinh them Tiền nhà; 5tr; 5; Không có danh mục này; ck',
      '/codinh them Lương cố định; 5tr; 5; Lương; ck',
      '/codinh them Tiền nhà; 5tr; 5; Nhà cửa; hàng xóm',
      '/codinh them Tiền nhà; 0; 5; Nhà cửa; ck',
    ]
    const before = await snapshot()
    for (const cmd of bad) {
      const reply = await codinh(cmd)
      expect(reply, cmd).toContain(SYNTAX)
      expect(await snapshot(), cmd).toBe(before)
    }
    expect(await templates()).toHaveLength(0)
  })

  it('AC-CODINH-03: /codinh liệt kê mã, tên, số tiền, ngày, người, trạng thái tháng này và tổng; chưa có mẫu thì gợi ý', async () => {
    const empty = await codinh('/codinh')
    expect(empty.startsWith('Chưa có khoản cố định. Ví dụ: /codinh them')).toBe(true)

    await seedTemplate(NHA)
    await seedOcc({ id: 'occ-nha', templateId: 'tpl-nha', due: '2026-12-05', status: 'da_tra', amount: 5000000 })
    await insertTxn({
      id: 'txn-nha',
      code: 'A001',
      amount: 5200000,
      category: 'chi_nha_cua',
      date: '2026-12-05',
      occurrenceId: 'occ-nha',
    })
    await seedTemplate(DIEN)
    await seedOcc({ id: 'occ-dien', templateId: 'tpl-dien', due: '2026-12-10', status: 'cho', amount: 850000 })
    await seedTemplate({ id: 'tpl-net', code: 'NET2', name: 'Internet', day: 25, amount: 300000, category: 'chi_dien_nuoc' })
    await seedTemplate({ id: 'tpl-bh', code: 'BH20', name: 'Bảo hiểm', day: 20, amount: 1000000, active: 0 })
    await seedOcc({ id: 'occ-bh', templateId: 'tpl-bh', due: '2026-12-20', status: 'cho', amount: 1000000 })
    await seedTemplate({ id: 'tpl-del', code: 'DEL1', name: 'Đã xoá', day: 1, amount: 100000, deletedAt: 5 })

    const reply = await codinh('/codinh')
    expect(reply.split('\n')).toEqual([
      'TN5A · Tiền nhà · 5.000.000 ₫ · ngày 5 · Chồng · Đã trả',
      'TD10 · Tiền điện · thay đổi · ngày 10 · Vợ · Chờ xác nhận',
      'BH20 · Bảo hiểm · 1.000.000 ₫ · ngày 20 · Chồng · Đang tắt',
      'NET2 · Internet · 300.000 ₫ · ngày 25 · Chồng · Chưa tới hạn',
      'Tổng cố định tháng 12: 6.350.000 ₫',
    ])
  })

  it('AC-CODINH-04: sửa, tắt/bật, xoá mềm mẫu; giao dịch cũ giữ nguyên; mã lạ báo không tìm thấy', async () => {
    await seedTemplate(NHA)
    await seedOcc({ id: 'occ-nha', templateId: 'tpl-nha', due: '2026-12-05', status: 'da_tra', amount: 5000000 })
    await insertTxn({
      id: 'txn-nha',
      code: 'A001',
      amount: 5000000,
      category: 'chi_nha_cua',
      date: '2026-12-05',
      occurrenceId: 'occ-nha',
    })

    const sua = await codinh('/codinh sua tn5a sotien 5,5tr')
    expect(sua.startsWith('Đã sửa TN5A')).toBe(true)
    let t = (await templates())[0]
    expect(t).toMatchObject({ amount: 5500000, version: 2, active: 1 })
    let l = await logs()
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({ entity: 'fixed_template', entity_id: 'tpl-nha', entity_code: 'TN5A', action: 'sua', actor_id: '1001' })
    expect(json(l[0]?.before_json ?? null)).toMatchObject({ amount: 5000000 })
    expect(json(l[0]?.after_json ?? null)).toMatchObject({ amount: 5500000 })

    const ngay = await codinh('/codinh sua TN5A ngay 7')
    expect(ngay.startsWith('Đã sửa TN5A')).toBe(true)
    t = (await templates())[0]
    expect(t).toMatchObject({ due_day: 7, amount: 5500000, version: 3 })
    expect(await logs()).toHaveLength(2)

    expect(await codinh('/codinh tat TN5A')).toBe('Đã tắt TN5A')
    expect((await templates())[0]?.active).toBe(0)
    expect(await codinh('/codinh tat TN5A')).toBe('Đã bật TN5A')
    expect((await templates())[0]?.active).toBe(1)
    l = await logs()
    expect(l).toHaveLength(4)
    expect(l.slice(2).every((x) => x.action === 'sua' && x.entity === 'fixed_template')).toBe(true)

    expect(await codinh('/codinh xoa TN5A')).toBe('Đã xoá khoản cố định TN5A')
    t = (await templates())[0]
    expect(t?.deleted_at).not.toBeNull()
    l = await logs()
    expect(l).toHaveLength(5)
    expect(l[4]).toMatchObject({ entity: 'fixed_template', entity_id: 'tpl-nha', action: 'xoa' })

    const txn = (await fixedTxns())[0]
    expect(txn).toMatchObject({ id: 'txn-nha', amount: 5000000, category_id: 'chi_nha_cua' })

    // xoá mềm: cron các tháng sau không tạo nháp
    const calls = await runCron(AT_0700('2027-01-10'))
    expect(messages(calls)).toHaveLength(0)
    expect(await occurrences()).toHaveLength(1)

    const before = await snapshot()
    for (const cmd of ['/codinh sua ZZZZ sotien 1tr', '/codinh tat ZZZZ', '/codinh xoa ZZZZ']) {
      expect(await codinh(cmd), cmd).toBe('Không tìm thấy khoản cố định ZZZZ')
    }
    expect(await snapshot()).toBe(before)
  })

  it('AC-CODINH-05: cron 07:00 tạo 1 occurrence cho và gửi tin nháp có nút Đã trả, chưa có giao dịch', async () => {
    await seedTemplate(NHA)
    const early = await runCron('2026-12-05T01:00:00Z')
    expect(messages(early)).toHaveLength(0)
    expect(await occurrences()).toHaveLength(0)

    const calls = await runCron(AT_0700('2026-12-05'))
    const sent = messages(calls)
    expect(sent).toHaveLength(1)
    const occ = await occurrences()
    expect(occ).toHaveLength(1)
    expect(occ[0]).toMatchObject({
      template_id: 'tpl-nha',
      month: '2026-12',
      due_date: '2026-12-05',
      status: 'cho',
      amount: 5000000,
      message_id: sent[0]?.resultId,
    })
    expect(sent[0]?.params.text).toBe('📌 Tiền nhà 5.000.000 ₫ · Nhà cửa · Chồng · đến hạn 05/12')
    expect(buttonsOf(sent[0]?.params ?? {})).toEqual([
      { text: '✅ Đã trả', callback_data: `f:${occ[0]?.id}:paid` },
    ])
    expect(await count('txn')).toBe(0)
  })

  it('AC-CODINH-06: bấm Đã trả tạo đúng 1 giao dịch chi, ghi xac_nhan, occurrence da_tra, sửa tin; bấm lại không tạo thêm', async () => {
    const { occ, messageId } = await rentCard()
    const start = tg.calls.length
    const { res, calls } = await pressCb(messageId, `f:${occ.id}:paid`, 1002)
    expect(res.status).toBe(200)

    const x = await fixedTxns()
    expect(x).toHaveLength(1)
    expect(x[0]).toMatchObject({
      kind: 'chi',
      amount: 5000000,
      category_id: 'chi_nha_cua',
      spender_id: '1001',
      entered_by_id: '1002',
      txn_date: '2026-12-05',
      fixed_occurrence_id: occ.id,
    })
    expect(x[0]?.short_code).toHaveLength(4)
    expect((await occurrences())[0]?.status).toBe('da_tra')

    const l = (await logs()).filter((r) => r.entity === 'transaction')
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({ entity_id: x[0]?.id, action: 'xac_nhan', actor_id: '1002' })

    const edit = lastOf(calls, 'editMessageText')
    expect(edit?.params.message_id).toBe(messageId)
    expect(edit?.params.text?.startsWith(`✅ Đã trả · ${x[0]?.short_code}`)).toBe(true)
    expect(ofMethod(calls, 'answerCallbackQuery')).toHaveLength(1)
    expect(tg.calls.length).toBeGreaterThan(start)

    // hai lần bấm đồng thời và một lần bấm sau
    const [a, b] = await Promise.all([
      pressCb(messageId, `f:${occ.id}:paid`, 1001),
      pressCb(messageId, `f:${occ.id}:paid`, 1002),
    ])
    const later = await pressCb(messageId, `f:${occ.id}:paid`, 1001)
    for (const r of [a, b, later]) {
      expect(r.res.status).toBe(200)
      expect(ofMethod(r.calls, 'answerCallbackQuery')[0]?.params.text).toContain('Đã trả rồi')
    }
    expect(await fixedTxns()).toHaveLength(1)
    expect((await logs()).filter((r) => r.entity === 'transaction')).toHaveLength(1)
  })

  it('AC-CODINH-06: (đồng thời) hai lần bấm đồng thời lần đầu vẫn chỉ tạo 1 giao dịch', async () => {
    const { occ, messageId } = await rentCard()
    await Promise.all([
      pressCb(messageId, `f:${occ.id}:paid`, 1001),
      pressCb(messageId, `f:${occ.id}:paid`, 1002),
    ])
    expect(await fixedTxns()).toHaveLength(1)
    expect((await occurrences())[0]?.status).toBe('da_tra')
    expect((await logs()).filter((r) => r.action === 'xac_nhan')).toHaveLength(1)
  })

  it('AC-CODINH-07: số tiền thay đổi, hỏi số tiền, reply sai thì hỏi lại, reply số tiền thì sửa tin, bấm Đã trả lưu giao dịch', async () => {
    await seedTemplate(DIEN)
    const calls = await runCron(AT_0700('2026-12-10'))
    const sent = messages(calls)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.params.text).toContain('Tiền điện tháng 12 bao nhiêu? Reply số tiền')
    expect(buttonsOf(sent[0]?.params ?? {})).toHaveLength(0)
    const messageId = sent[0]?.resultId ?? 0
    let occ = (await occurrences())[0]
    expect(occ).toMatchObject({ status: 'cho', amount: null, message_id: messageId, due_date: '2026-12-10' })

    const drafts = await count('draft')
    const wrong = await sendText('không biết nữa', {
      from: 1001,
      replyTo: { messageId, isBot: true, text: sent[0]?.params.text },
    })
    expect(messages(wrong.calls).some((c) => (c.params.text ?? '').includes('Reply số tiền'))).toBe(true)
    expect((await occurrences())[0]?.amount).toBeNull()
    expect(await count('draft')).toBe(drafts)
    expect(await count('txn')).toBe(0)

    const right = await sendText('850k', {
      from: 1002,
      replyTo: { messageId, isBot: true, text: sent[0]?.params.text },
    })
    occ = (await occurrences())[0]
    expect(occ?.amount).toBe(850000)
    expect(await count('draft')).toBe(drafts)
    const edit = lastOf(right.calls, 'editMessageText')
    expect(edit?.params.message_id).toBe(messageId)
    expect(edit?.params.text).toContain('Tiền điện 850.000 ₫')
    expect(buttonsOf(edit?.params ?? {})).toEqual([
      { text: '✅ Đã trả', callback_data: `f:${occ?.id}:paid` },
    ])
    expect(await count('txn')).toBe(0)

    await pressCb(messageId, `f:${occ?.id}:paid`, 1001)
    const x = await fixedTxns()
    expect(x).toHaveLength(1)
    expect(x[0]).toMatchObject({
      kind: 'chi',
      amount: 850000,
      category_id: 'chi_dien_nuoc',
      spender_id: '1002',
      entered_by_id: '1001',
      txn_date: '2026-12-10',
      fixed_occurrence_id: occ?.id,
    })
    expect((await logs()).filter((r) => r.action === 'xac_nhan')).toHaveLength(1)
  })

  it('AC-CODINH-08: chỉ ngày 08/12 nhắc đúng 1 lần, ghi reminded_at; đã xác nhận trước đó thì không nhắc', async () => {
    await seedTemplate(NHA)
    await seedTemplate({ id: 'tpl-net', code: 'NET2', name: 'Internet', day: 5, amount: 300000, category: 'chi_dien_nuoc' })
    const first = messages(await runCron(AT_0700('2026-12-05')))
    expect(first).toHaveLength(2)
    const nha = (await occurrences()).find((o) => o.template_id === 'tpl-nha')
    const net = (await occurrences()).find((o) => o.template_id === 'tpl-net')
    const netMsg = first.find((c) => (c.params.text ?? '').includes('Internet'))
    await pressCb(netMsg?.resultId ?? 0, `f:${net?.id}:paid`, 1001)

    const perDay: Record<string, string[]> = {}
    for (const d of ['06', '07', '08', '09', '10']) {
      const calls = await runCron(AT_0700(`2026-12-${d}`))
      perDay[d] = messages(calls).map((c) => c.params.text ?? '')
      if (d === '08') {
        const m = messages(calls)[0]
        expect(buttonsOf(m?.params ?? {})).toEqual([
          { text: '✅ Đã trả', callback_data: `f:${nha?.id}:paid` },
        ])
      }
    }
    expect(perDay['06']).toEqual([])
    expect(perDay['07']).toEqual([])
    expect(perDay['08']).toHaveLength(1)
    expect(perDay['08']?.[0]).toContain('⏰ Tiền nhà (05/12) chưa xác nhận')
    expect(perDay['09']).toEqual([])
    expect(perDay['10']).toEqual([])
    const after = (await occurrences()).find((o) => o.id === nha?.id)
    expect(after?.reminded_at).not.toBeNull()
    expect((await occurrences()).find((o) => o.id === net?.id)?.reminded_at).toBeNull()
  })

  it('AC-CODINH-09: cron chạy lại cùng ngày hoặc đồng thời vẫn chỉ 1 occurrence và 1 tin nháp', async () => {
    await seedTemplate(NHA)
    const start = tg.calls.length
    await Promise.all([runCron(AT_0700('2026-12-05')), runCron(AT_0700('2026-12-05'))])
    expect(await occurrences()).toHaveLength(1)
    expect(ofMethod(tg.calls.slice(start), 'sendMessage')).toHaveLength(1)

    const again = await runCron(AT_0700('2026-12-05'))
    expect(messages(again)).toHaveLength(0)
    expect(await occurrences()).toHaveLength(1)
    expect(ofMethod(tg.calls.slice(start), 'sendMessage')).toHaveLength(1)
  })

  it('AC-CODINH-10: ngày 31 gửi vào ngày cuối tháng (30/11 và 28/02/2027)', async () => {
    await seedTemplate({ id: 'tpl-31', code: 'T31A', name: 'Tiền học', day: 31, amount: 2000000, firstMonth: '2026-11' })

    expect(messages(await runCron(AT_0700('2026-11-29')))).toHaveLength(0)
    const nov = messages(await runCron(AT_0700('2026-11-30')))
    expect(nov).toHaveLength(1)
    expect(nov[0]?.params.text).toContain('đến hạn 30/11')
    expect((await occurrences())[0]).toMatchObject({ month: '2026-11', due_date: '2026-11-30' })

    expect(messages(await runCron(AT_0700('2027-02-27')))).toHaveLength(0)
    const feb = messages(await runCron(AT_0700('2027-02-28')))
    expect(feb).toHaveLength(1)
    expect(feb[0]?.params.text).toContain('đến hạn 28/02')
    const occ = (await occurrences()).find((o) => o.month === '2027-02')
    expect(occ).toMatchObject({ due_date: '2027-02-28', status: 'cho' })
  })

  it('AC-CODINH-11: mẫu tắt không có nháp; mẫu tạo ngày 16/12 không gửi bù, gửi từ 05/01/2027', async () => {
    await seedTemplate({ id: 'tpl-off', code: 'OFF1', name: 'Đã tắt', day: 5, amount: 100000, active: 0 })
    await codinh('/codinh them Tiền gym; 500k; 5; Nhà cửa; ck')
    const gym = (await templates()).find((t) => t.name === 'Tiền gym')
    expect(gym?.first_month).toBe('2027-01')

    // ngày đến hạn còn ở phía sau thì tính từ tháng này; đúng hôm nay thì sang tháng sau
    await codinh('/codinh them Học phí; 2tr; 20; Nhà cửa; vk')
    await codinh('/codinh them Báo chí; 100k; 16; Nhà cửa; vk')
    const all = await templates()
    expect(all.find((t) => t.name === 'Học phí')?.first_month).toBe('2026-12')
    expect(all.find((t) => t.name === 'Báo chí')?.first_month).toBe('2027-01')

    const dec17 = messages(await runCron(AT_0700('2026-12-17')))
    expect(dec17).toHaveLength(0)
    expect(await occurrences()).toHaveLength(0)

    const dec20 = messages(await runCron(AT_0700('2026-12-20')))
    expect(dec20).toHaveLength(1)
    expect(dec20[0]?.params.text).toContain('Học phí')

    expect(messages(await runCron(AT_0700('2027-01-04')))).toHaveLength(0)
    const jan = messages(await runCron(AT_0700('2027-01-05')))
    expect(jan.some((c) => (c.params.text ?? '').includes('Tiền gym'))).toBe(true)
    const occ = (await occurrences()).filter((o) => o.template_id === gym?.id)
    expect(occ).toHaveLength(1)
    expect(occ[0]).toMatchObject({ month: '2027-01', due_date: '2027-01-05' })
    expect((await occurrences()).some((o) => o.template_id === 'tpl-off')).toBe(false)
  })

  it('AC-CODINH-12: chi cố định không tăng đã tiêu hạn mức, không cảnh báo mốc; /sodu có cộng 5tr', async () => {
    await seedBudget('chi_nha_cua', 2000000)
    await seedOpening(0, '2026-12-01')
    await insertTxn({ id: 'flex', code: 'F001', amount: 1000000, category: 'chi_nha_cua', date: '2026-12-02' })
    const { occ, messageId } = await rentCard()

    const { calls } = await pressCb(messageId, `f:${occ.id}:paid`, 1001)
    expect(messages(calls)).toHaveLength(0)
    expect(await alerts()).toEqual([])
    expect(await fixedTxns()).toHaveLength(2)

    const hm = await codinh('/hanmuc')
    const line = hm.split('\n').find((l) => l.startsWith('Nhà cửa')) ?? ''
    expect(line).toMatch(/ 50% · 1tr \/ 2tr$/)

    const s = await sodu()
    expect(s.lines[0]).toBe('Số dư quỹ: -6.000.000 ₫')
    expect(s.lines[1]).toBe('Tháng 12/2026: Thu 0 ₫ · Chi 6.000.000 ₫')
  })

  it('AC-CODINH-13: người lạ gõ /codinh them hoặc bấm Đã trả bị bỏ qua, 200, không gọi Telegram, D1 không đổi', async () => {
    const { occ, messageId } = await rentCard()
    const before = await snapshot()
    const start = tg.calls.length

    const add = await sendText('/codinh them Tiền gym; 500k; 5; Nhà cửa; ck', { from: 3003 })
    expect(add.res.status).toBe(200)
    const list = await sendText('/codinh', { from: 3003 })
    expect(list.res.status).toBe(200)
    const press = await pressCb(messageId, `f:${occ.id}:paid`, 3003)
    expect(press.res.status).toBe(200)

    expect(tg.calls.length).toBe(start)
    expect(await snapshot()).toBe(before)
    expect((await occurrences())[0]?.status).toBe('cho')
    expect(await db.prepare('SELECT COUNT(*) AS n FROM fixed_template').first()).toEqual({ n: 1 })
  })

  it('AC-CODINH-VALIDATION: đầu vào nguy hiểm (tên khổng lồ, số âm hoặc khổng lồ, thẻ script, callback giả) bị từ chối, D1 không đổi', async () => {
    const before = await snapshot()
    const bad = [
      `/codinh them ${'x'.repeat(5000)}; 5tr; 5; Nhà cửa; ck`,
      '/codinh them Tiền nhà; -5tr; 5; Nhà cửa; ck',
      '/codinh them Tiền nhà; 99999999999tr; 5; Nhà cửa; ck',
      '/codinh them Tiền nhà; 5tr; abc; Nhà cửa; ck',
      '/codinh them Tiền nhà; 5tr; 5; <script>alert(1)</script>; ck',
      '/codinh them Tiền nhà; 5tr; 5; Nhà cửa; ck; thừa; thừa',
    ]
    for (const cmd of bad) {
      const reply = await codinh(cmd.slice(0, 4096))
      expect(reply, cmd.slice(0, 60)).toContain('Cú pháp')
      expect(reply).not.toContain('<script>')
      expect(await snapshot(), cmd.slice(0, 60)).toBe(before)
    }

    const start = tg.calls.length
    const fake = await pressCb(9999, 'f:khong-ton-tai:paid', 1001)
    expect(fake.res.status).toBe(200)
    expect(ofMethod(tg.calls.slice(start), 'sendMessage')).toHaveLength(0)
    expect(await snapshot()).toBe(before)
  })

  it('AC-CODINH-01: /codinh thêm có dấu (và /codinh@bot thêm) cũng thêm được', async () => {
    const r1 = await codinh('/codinh thêm Tiền nước; 200k; 15; Điện nước & Internet; vk')
    const r2 = await codinh('/codinh@chitieu_bot them Tiền nước; 200k; 15; Điện nước & Internet; vk')
    const t = await templates()
    expect(t).toHaveLength(2)
    for (const [reply, row] of [
      [r1, t[0]],
      [r2, t[1]],
    ] as const) {
      expect(reply).toBe(
        `Đã thêm khoản cố định ${row?.short_code}: Tiền nước · 200.000 ₫ · ngày 15 · Điện nước & Internet · Vợ`,
      )
      expect(row).toMatchObject({ amount: 200000, due_day: 15, spender_id: '1002', active: 1 })
    }
  })

  it('AC-CODINH-04: mẫu đã xoá hoặc tắt không được nhắc và nút Đã trả cũ không tạo giao dịch', async () => {
    await seedTemplate(NHA)
    await seedTemplate({ id: 'tpl-net', code: 'NET2', name: 'Internet', day: 5, amount: 300000, category: 'chi_dien_nuoc' })
    const first = messages(await runCron(AT_0700('2026-12-05')))
    expect(first).toHaveLength(2)
    const occs = await occurrences()
    const nha = occs.find((o) => o.template_id === 'tpl-nha')
    const net = occs.find((o) => o.template_id === 'tpl-net')
    const msgOf = (name: string) =>
      first.find((c) => (c.params.text ?? '').includes(name))?.resultId ?? 0

    await codinh('/codinh xoa TN5A')
    await codinh('/codinh tat NET2')

    const reminders = await runCron(AT_0700('2026-12-08'))
    expect(messages(reminders)).toHaveLength(0)

    const delPress = await pressCb(msgOf('Tiền nhà'), `f:${nha?.id}:paid`, 1001)
    expect(delPress.res.status).toBe(200)
    expect(ofMethod(delPress.calls, 'answerCallbackQuery')[0]?.params.text).toContain('đã xoá')
    expect((await occurrences()).find((o) => o.id === nha?.id)?.status).toBe('bo_qua')

    const offPress = await pressCb(msgOf('Internet'), `f:${net?.id}:paid`, 1002)
    expect(offPress.res.status).toBe(200)
    expect(ofMethod(offPress.calls, 'answerCallbackQuery')[0]?.params.text).toContain('đang tắt')

    expect(await fixedTxns()).toHaveLength(0)
    expect((await logs()).filter((l) => l.action === 'xac_nhan')).toHaveLength(0)
  })

  it('AC-CODINH-11: bật lại hoặc sửa ngày về ngày đã qua thì không gửi bù tháng này', async () => {
    await seedTemplate(NHA)
    await seedTemplate({ id: 'tpl-net', code: 'NET2', name: 'Internet', day: 25, amount: 300000, category: 'chi_dien_nuoc' })

    await codinh('/codinh tat TN5A')
    await codinh('/codinh tat TN5A')
    let t = await templates()
    expect(t.find((x) => x.id === 'tpl-nha')).toMatchObject({ active: 1, first_month: '2027-01' })

    const sua = await codinh('/codinh sua NET2 ngay 3')
    expect(sua.startsWith('Đã sửa NET2')).toBe(true)
    t = await templates()
    expect(t.find((x) => x.id === 'tpl-net')).toMatchObject({ due_day: 3, first_month: '2027-01' })

    const calls = await runCron(AT_0700('2026-12-17'))
    expect(messages(calls)).toHaveLength(0)
    expect(await occurrences()).toHaveLength(0)
  })

  it('AC-CODINH-07: reply vào nháp khoản số tiền cố định không đổi số tiền', async () => {
    const { messageId, msg } = await rentCard()
    const { res, calls } = await sendText('850k', {
      from: 1002,
      replyTo: { messageId, isBot: true, text: msg.params.text },
    })
    expect(res.status).toBe(200)
    expect((await occurrences())[0]?.amount).toBe(5000000)
    expect(
      ofMethod(calls, 'editMessageText').filter((c) => c.params.message_id === messageId),
    ).toHaveLength(0)
  })
})
