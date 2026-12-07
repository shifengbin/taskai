package agent

import (
	"bufio"
	"bytes"
	"errors"
	"io"
	"os"
)

// scanHistoryLines 逐行读取记录文件，跳过空行，单行长度不设上限。
func scanHistoryLines(path string, each func(line []byte) error) error {
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()
	reader := bufio.NewReaderSize(file, historyFileReadBuf)
	for {
		line, readErr := reader.ReadBytes('\n')
		line = bytes.TrimSpace(line)
		if len(line) > 0 {
			if err := each(line); err != nil {
				return err
			}
		}
		if readErr != nil {
			if errors.Is(readErr, io.EOF) {
				return nil
			}
			return readErr
		}
	}
}
