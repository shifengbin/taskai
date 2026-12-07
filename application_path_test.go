package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestEnsureUserCommandPathAddsUserCommandDirectories(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("PATH", "/usr/bin")

	ensureUserCommandPath()

	got := os.Getenv("PATH")
	for _, directory := range []string{
		filepath.Join(home, ".local", "bin"),
		filepath.Join(home, "bin"),
	} {
		if !containsPathDirectory(got, directory) {
			t.Fatalf("PATH = %q，缺少目录 %q", got, directory)
		}
	}
}

func TestAppendPathDirectoriesPreservesExistingEntriesAndAppendsMissing(t *testing.T) {
	existing := filepath.Join(t.TempDir(), "existing")
	homeBin := filepath.Join(t.TempDir(), "bin")
	userBin := filepath.Join(t.TempDir(), ".local", "bin")
	pathValue := existing + string(os.PathListSeparator) + homeBin

	got := appendPathDirectories(pathValue, userBin, homeBin)
	want := pathValue + string(os.PathListSeparator) + userBin
	if got != want {
		t.Fatalf("appendPathDirectories() = %q，期望 %q", got, want)
	}
}

func TestAppendPathDirectoriesHandlesEmptyPath(t *testing.T) {
	first := filepath.Join(t.TempDir(), "first")
	second := filepath.Join(t.TempDir(), "second")
	want := first + string(os.PathListSeparator) + second

	if got := appendPathDirectories("", first, second); got != want {
		t.Fatalf("appendPathDirectories() = %q，期望 %q", got, want)
	}
}

func containsPathDirectory(pathValue, directory string) bool {
	for _, entry := range filepath.SplitList(pathValue) {
		if filepath.Clean(entry) == filepath.Clean(directory) {
			return true
		}
	}
	return false
}
