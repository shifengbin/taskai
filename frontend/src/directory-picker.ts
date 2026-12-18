import {selectNativeDirectory} from './platform'

export type DirectoryPicker = () => Promise<string>

export const nativeDirectoryPicker: DirectoryPicker = async () => {
	const selected = await selectNativeDirectory()
	return typeof selected === 'string' ? selected : ''
}
