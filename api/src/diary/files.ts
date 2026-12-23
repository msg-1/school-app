import type { Request, Response } from 'express'
import type { Tx } from '../common/db.js'
import { AppError, notFound } from '../common/errors.js'

export const MAX_FILES = 3
const MB = 1024 * 1024
const MAX = 5 * MB
/** shortcut: documents are kept in the database and in each of the 30 nightly copies, so a school gets 1 GB. Move them to file storage when schools need more. */
const SPACE = 1024 * MB

const OFFICE = { docx: ['word/', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], xlsx: ['xl/', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], pptx: ['ppt/', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'] } as const
/** What the file really is, by its content and not by its name. Null for everything that is not allowed. */
export function kindOf(name: string, data: Buffer): { type: string; ends: string } | null {
  if (data.subarray(0, 5).toString('latin1') === '%PDF-') return { type: 'application/pdf', ends: 'pdf' }
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { type: 'image/jpeg', ends: 'jpg' }
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: 'image/png', ends: 'png' }
  const ends = name.toLowerCase().split('.').at(-1) as keyof typeof OFFICE
  if (Object.hasOwn(OFFICE, ends) && data.subarray(0, 4).toString('latin1') === 'PK\x03\x04' && data.includes('[Content_Types].xml') && data.includes(OFFICE[ends][0]) && !data.includes('vbaProject')) return { type: OFFICE[ends][1], ends }
  return null
}
/** A name that is safe in a header and on every computer, with the ending of what the file really is. */
export function safeName(name: string, ends: string) {
  const base = name.replace(/\.[^.]*$/, '').replace(/[\p{C}\\/:*?"<>|]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).trim()
  return `${base || 'Document'}.${ends}`
}

/** Reads the document from the request. Only after the guard has let the person in. */
export async function readFile(req: Request) {
  if (!req.is('application/octet-stream')) throw new AppError(400, 'INVALID_INPUT', 'Choose a document.')
  const parts: Buffer[] = []
  let size = 0
  try {
    for await (const part of req) {
      size += part.length
      if (size > MAX) throw new AppError(413, 'TOO_LARGE', 'This document is larger than 5 MB. Send a smaller one.')
      parts.push(part)
    }
  } catch (e) {
    throw e instanceof AppError ? e : new AppError(400, 'CUT_OFF', 'The document did not arrive. Try again.')
  }
  return Buffer.concat(parts)
}

/** Saved before the message is sent. The message then takes it along. */
export async function addFile(q: Tx, schoolId: string, userId: string, name: string, data: Buffer) {
  const kind = kindOf(name, data)
  if (!kind) throw new AppError(400, 'WRONG_KIND', 'Only PDF, JPG, PNG, Word, Excel and PowerPoint documents can be sent. Save an old Word or Excel file in the new format first.')
  // Chosen but never sent.
  await q.rows(`delete from diary_files where message_id is null and created_at < now() - interval '1 day'`)
  const { used } = (await q.one<{ used: number }>('select coalesce(sum(size), 0)::bigint as used from diary_files'))!
  if (used + data.length > SPACE) throw new AppError(409, 'NO_SPACE', 'Your school has used all its space for documents. Write the message without one, and tell the platform owner.')
  return (await q.one(`insert into diary_files (school_id, name, type, size, data, added_by) values ($1, $2, $3, $4, $5, $6) returning id, name, type, size`, [schoolId, safeName(name, kind.ends), kind.type, data.length, data, userId]))!
}
export async function attach(q: Tx, messageId: string, files: string[], userId: string) {
  const rows = await q.rows<{ name: string }>('update diary_files set message_id = $1 where id = any($2) and message_id is null and added_by = $3 returning name', [messageId, files, userId])
  if (rows.length !== new Set(files).size) throw new AppError(409, 'FILE_GONE', 'A document is no longer there. Remove it and add it again.')
  return rows.map((r) => r.name)
}

export type Doc = { name: string; type: string; data: Buffer }
/** Pictures and PDFs open in the browser. Everything else is saved. */
export function sendFile(res: Response, f: Doc | null | undefined) {
  if (!f) throw notFound('document')
  const how = f.type.startsWith('image/') || f.type === 'application/pdf' ? 'inline' : 'attachment'
  res.set({ 'Content-Type': f.type, 'Content-Length': String(f.data.length), 'Content-Disposition': `${how}; filename="${f.name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}` })
  res.end(f.data)
}
