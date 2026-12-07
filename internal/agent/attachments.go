package agent

import (
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	AttachmentKindImage = "image"
	AttachmentKindText  = "text"
	AttachmentKindPDF   = "pdf"
	AttachmentKindOther = "other"

	maxAttachmentSize  int64 = 20 * 1024 * 1024
	maxAttachmentTotal int64 = 50 * 1024 * 1024
	maxAttachmentCount       = 10
	maxInlineTextSize  int64 = 32 * 1024
	maxPreviewSize     int64 = 2 * 1024 * 1024
)

type Attachment struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Path           string `json:"path"`
	Kind           string `json:"kind"`
	Size           int64  `json:"size"`
	PreviewDataURL string `json:"previewDataUrl,omitempty"`
	Copied         bool   `json:"copied"`
}

func (session *Session) addAttachments(paths []string) ([]Attachment, error) {
	added := make([]Attachment, 0, len(paths))
	var result error
	for _, path := range paths {
		attachment, err := session.addAttachment(path)
		if err != nil {
			result = errors.Join(result, err)
			continue
		}
		added = append(added, attachment)
	}
	return added, result
}

func (session *Session) addAttachment(path string) (Attachment, error) {
	canonical, err := filepath.EvalSymlinks(path)
	if err != nil {
		return Attachment{}, fmt.Errorf("附件不可用: %s", filepath.Base(path))
	}
	info, err := os.Stat(canonical)
	if err != nil || !info.Mode().IsRegular() {
		return Attachment{}, fmt.Errorf("附件不是普通文件: %s", filepath.Base(path))
	}
	if info.Size() > maxAttachmentSize {
		return Attachment{}, fmt.Errorf("附件超过 20MB: %s", filepath.Base(path))
	}
	kind := detectAttachmentKind(canonical)
	if kind == AttachmentKindOther {
		// Other files are allowed but still require a readable path.
	}

	session.mu.Lock()
	if len(session.attachments) >= maxAttachmentCount {
		session.mu.Unlock()
		return Attachment{}, errors.New("附件数量超过上限")
	}
	total := int64(0)
	for _, current := range session.attachments {
		total += current.Size
	}
	session.mu.Unlock()
	if total+info.Size() > maxAttachmentTotal {
		return Attachment{}, errors.New("附件总大小超过 50MB")
	}

	copiedPath := canonical
	copied := false
	if !pathInside(session.Directory, canonical) {
		if session.attachmentDir == "" {
			return Attachment{}, errors.New("附件临时目录不可用")
		}
		attachmentID := randomHex(8)
		target := filepath.Join(session.attachmentDir, attachmentID+"-"+filepath.Base(canonical))
		if err := copyFile(canonical, target); err != nil {
			return Attachment{}, fmt.Errorf("复制附件失败: %s", filepath.Base(canonical))
		}
		copiedPath = target
		copied = true
	}
	attachment := Attachment{
		ID:     randomHex(8),
		Name:   filepath.Base(canonical),
		Path:   copiedPath,
		Kind:   kind,
		Size:   info.Size(),
		Copied: copied,
	}
	if kind == AttachmentKindImage && info.Size() <= maxPreviewSize {
		if data, err := os.ReadFile(copiedPath); err == nil {
			mime := http.DetectContentType(data)
			attachment.PreviewDataURL = "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
		}
	}

	session.mu.Lock()
	session.attachments[attachment.ID] = attachment
	session.mu.Unlock()
	return attachment, nil
}

func (session *Session) addAttachmentData(name, mediaType string, data []byte) (Attachment, error) {
	if len(data) == 0 {
		return Attachment{}, errors.New("附件内容为空")
	}
	if int64(len(data)) > maxAttachmentSize {
		return Attachment{}, errors.New("附件超过 20MB")
	}
	if session.attachmentDir == "" {
		return Attachment{}, errors.New("附件临时目录不可用")
	}

	session.mu.Lock()
	if len(session.attachments) >= maxAttachmentCount {
		session.mu.Unlock()
		return Attachment{}, errors.New("附件数量超过上限")
	}
	total := int64(0)
	for _, current := range session.attachments {
		total += current.Size
	}
	session.mu.Unlock()
	if total+int64(len(data)) > maxAttachmentTotal {
		return Attachment{}, errors.New("附件总大小超过 50MB")
	}

	safeName := attachmentName(name, mediaType)
	attachmentID := randomHex(8)
	target := filepath.Join(session.attachmentDir, attachmentID+"-"+safeName)
	if err := os.WriteFile(target, data, 0o600); err != nil {
		return Attachment{}, fmt.Errorf("保存附件失败: %s", safeName)
	}
	kind := attachmentKindFromData(safeName, mediaType, data)
	attachment := Attachment{
		ID: attachmentID, Name: safeName, Path: target, Kind: kind, Size: int64(len(data)), Copied: true,
	}
	if kind == AttachmentKindImage && len(data) <= int(maxPreviewSize) {
		mime := mediaType
		if mime == "" {
			mime = http.DetectContentType(data)
		}
		attachment.PreviewDataURL = "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
	}
	session.mu.Lock()
	session.attachments[attachment.ID] = attachment
	session.mu.Unlock()
	return attachment, nil
}

func attachmentBaseMediaType(mediaType string) string {
	return strings.TrimSpace(strings.Split(mediaType, ";")[0])
}

func attachmentName(name, mediaType string) string {
	safe := filepath.Base(strings.TrimSpace(name))
	if safe == "" || safe == "." || safe == string(filepath.Separator) {
		safe = "粘贴的附件"
	}
	baseMediaType := attachmentBaseMediaType(mediaType)
	if filepath.Ext(safe) == "" {
		switch baseMediaType {
		case "image/png":
			safe += ".png"
		case "image/jpeg":
			safe += ".jpg"
		case "image/gif":
			safe += ".gif"
		case "image/webp":
			safe += ".webp"
		case "application/pdf":
			safe += ".pdf"
		case "text/plain":
			safe += ".txt"
		}
	}
	return safe
}

func attachmentKindFromData(name, mediaType string, data []byte) string {
	mediaType = attachmentBaseMediaType(mediaType)
	extension := strings.ToLower(filepath.Ext(name))
	switch extension {
	case ".png", ".jpg", ".jpeg", ".gif", ".webp":
		return AttachmentKindImage
	case ".pdf":
		return AttachmentKindPDF
	}
	switch {
	case strings.HasPrefix(mediaType, "image/"):
		return AttachmentKindImage
	case mediaType == "application/pdf":
		return AttachmentKindPDF
	case strings.HasPrefix(mediaType, "text/"):
		return AttachmentKindText
	}
	header := data
	if len(header) > 512 {
		header = header[:512]
	}
	if strings.HasPrefix(string(header), "%PDF") {
		return AttachmentKindPDF
	}
	if isLikelyText(header) {
		return AttachmentKindText
	}
	return AttachmentKindOther
}

func (manager *Manager) AddAttachmentData(taskID, sessionID, name, mediaType, encoded string) ([]Attachment, error) {
	session := manager.session(taskID, sessionID)
	if session == nil {
		return nil, errors.New("代理会话不存在")
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, errors.New("附件数据格式不正确")
	}
	attachment, err := session.addAttachmentData(name, mediaType, data)
	if err != nil {
		session.emit(EventError, ErrorEventData{Message: err.Error()})
		return nil, err
	}
	return []Attachment{attachment}, nil
}

func (session *Session) removeAttachment(attachmentID string) error {
	session.mu.Lock()
	attachment, found := session.attachments[attachmentID]
	if found {
		delete(session.attachments, attachmentID)
	}
	session.mu.Unlock()
	if !found {
		return nil
	}
	if attachment.Copied && attachment.Path != "" {
		return os.Remove(attachment.Path)
	}
	return nil
}

func (session *Session) attachmentContent(attachmentID string) (Attachment, error) {
	session.mu.Lock()
	defer session.mu.Unlock()
	attachment, found := session.attachments[attachmentID]
	if !found {
		return Attachment{}, errors.New("附件不存在")
	}
	return attachment, nil
}

func (session *Session) cleanupAttachments() {
	session.mu.Lock()
	directory := session.attachmentDir
	session.attachments = make(map[string]Attachment)
	session.mu.Unlock()
	if directory != "" {
		_ = os.RemoveAll(directory)
	}
}

func detectAttachmentKind(path string) string {
	extension := strings.ToLower(filepath.Ext(path))
	switch extension {
	case ".png", ".jpg", ".jpeg", ".gif", ".webp":
		return AttachmentKindImage
	case ".pdf":
		return AttachmentKindPDF
	}
	file, err := os.Open(path)
	if err != nil {
		return AttachmentKindOther
	}
	defer file.Close()
	header := make([]byte, 512)
	count, _ := file.Read(header)
	header = header[:count]
	if count == 0 {
		return AttachmentKindText
	}
	if strings.HasPrefix(string(header), "%PDF") {
		return AttachmentKindPDF
	}
	mime := http.DetectContentType(header)
	if strings.HasPrefix(mime, "image/") {
		return AttachmentKindImage
	}
	if strings.HasPrefix(mime, "text/") || isLikelyText(header) {
		return AttachmentKindText
	}
	return AttachmentKindOther
}

func isLikelyText(header []byte) bool {
	if len(header) == 0 {
		return true
	}
	for _, value := range header {
		if value == 0 {
			return false
		}
	}
	return true
}

func pathInside(base, path string) bool {
	baseAbs, err := filepath.Abs(base)
	if err != nil {
		return false
	}
	pathAbs, err := filepath.Abs(path)
	if err != nil {
		return false
	}
	relative, err := filepath.Rel(baseAbs, pathAbs)
	if err != nil {
		return false
	}
	return relative != ".." && !strings.HasPrefix(relative, ".."+string(os.PathSeparator))
}

func copyFile(source, target string) error {
	input, err := os.Open(source)
	if err != nil {
		return err
	}
	defer input.Close()
	output, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	defer output.Close()
	_, err = io.Copy(output, input)
	return err
}

// CleanupStaleAttachmentDirectories removes temporary attachment directories
// left behind by an earlier crash. Only directories older than one day are
// removed so a concurrently starting application is not affected.
func CleanupStaleAttachmentDirectories() {
	entries, err := os.ReadDir(os.TempDir())
	if err != nil {
		return
	}
	for _, entry := range entries {
		if !entry.IsDir() || !strings.HasPrefix(entry.Name(), "taskai-agent-") {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		if age := time.Since(info.ModTime()); age > 24*time.Hour {
			_ = os.RemoveAll(filepath.Join(os.TempDir(), entry.Name()))
		}
	}
}
