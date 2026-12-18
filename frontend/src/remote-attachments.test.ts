import {describe, expect, it, vi} from 'vitest'

const readFileAsBase64 = vi.hoisted(() => vi.fn())

vi.mock('./platform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./platform')>()
  return {...actual, readFileAsBase64}
})

import {maxRemoteAttachmentSize, uploadLocalFilesAsAttachments} from './remote-attachments'

function makeFile(name: string, size: number, type = 'text/plain'): File {
  const file = new File(['内容'], name, {type})
  Object.defineProperty(file, 'size', {value: size})
  return file
}

describe('remote attachment upload', () => {
  it('uploads selected local files with base64 data', async () => {
    readFileAsBase64.mockResolvedValue('aGVsbG8=')
    const upload = vi.fn(async (name: string) => [{id: `att-${name}`, name, path: '', kind: 'file', size: 5, copied: true}])
    const onError = vi.fn()
    const added = await uploadLocalFilesAsAttachments([makeFile('目录.txt', 5)], upload, onError)

    expect(readFileAsBase64).toHaveBeenCalledWith(expect.any(File))
    expect(upload).toHaveBeenCalledWith('目录.txt', 'text/plain', 'aGVsbG8=')
    expect(added).toHaveLength(1)
    expect(added[0].id).toBe('att-目录.txt')
    expect(onError).not.toHaveBeenCalled()
  })

  it('rejects oversize files and continues uploading remaining files', async () => {
    readFileAsBase64.mockResolvedValue('b2s=')
    const upload = vi.fn(async (name: string) => [{id: `att-${name}`, name, path: '', kind: 'file', size: 2, copied: true}])
    const onError = vi.fn()
    const added = await uploadLocalFilesAsAttachments([
      makeFile('大文件.bin', maxRemoteAttachmentSize + 1, 'application/octet-stream'),
      makeFile('小文件.txt', 2),
    ], upload, onError)

    expect(onError).toHaveBeenCalledTimes(1)
    expect((onError.mock.calls[0][0] as Error).message).toContain('超过 20MB 上限')
    expect(upload).toHaveBeenCalledTimes(1)
    expect(upload).toHaveBeenCalledWith('小文件.txt', 'text/plain', 'b2s=')
    expect(added).toHaveLength(1)
  })

  it('reports upload failures without dropping other attachments', async () => {
    readFileAsBase64.mockResolvedValueOnce('YQ==').mockResolvedValueOnce('Yg==')
    const upload = vi.fn()
      .mockRejectedValueOnce(new Error('上传失败'))
      .mockResolvedValueOnce([{id: 'att-b', name: 'b.txt', path: '', kind: 'file', size: 1, copied: true}])
    const onError = vi.fn()
    const added = await uploadLocalFilesAsAttachments([makeFile('a.txt', 1), makeFile('b.txt', 1)], upload, onError)

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({message: '上传失败'}))
    expect(added.map((item) => item.id)).toEqual(['att-b'])
  })
})
