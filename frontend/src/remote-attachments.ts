import type {AgentAttachment} from './agent-chat'
import {readFileAsBase64} from './platform'

export const maxRemoteAttachmentSize = 20 * 1024 * 1024

export type UploadAttachmentData = (name: string, mediaType: string, data: string) => Promise<AgentAttachment[]>

/** 逐个读取手机本地文件并上传为 Agent 附件，超限或失败的文件跳过并回调错误。 */
export async function uploadLocalFilesAsAttachments(
  files: File[],
  upload: UploadAttachmentData,
  onError: (error: unknown) => void,
): Promise<AgentAttachment[]> {
  const added: AgentAttachment[] = []
  for (const file of files) {
    if (file.size > maxRemoteAttachmentSize) {
      onError(new Error(`附件 ${file.name || '文件'} 超过 20MB 上限`))
      continue
    }
    try {
      const data = await readFileAsBase64(file)
      const items = await upload(file.name || '附件', file.type || 'application/octet-stream', data)
      added.push(...items)
    } catch (error) {
      onError(error)
    }
  }
  return added
}
