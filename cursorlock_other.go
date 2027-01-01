//go:build !darwin

package main

import "unsafe"

func setNativeMouseDeltaHandler(fn func(dx, dy float64)) {}

func platformLockCursor(nativeWindow unsafe.Pointer) bool {
	return false
}

func platformUnlockCursor() {}
