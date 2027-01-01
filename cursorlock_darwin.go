//go:build darwin

package main

/*
#cgo CFLAGS: -fobjc-arc
#cgo LDFLAGS: -framework Cocoa -framework CoreGraphics

int nativeLockCursorInWindow(void *nsWindowPtr);
void nativeUnlockCursor(void);
*/
import "C"

import (
	"sync"
	"unsafe"
)

var (
	nativeDeltaMu sync.RWMutex
	nativeDeltaCb func(dx, dy float64)
)

func setNativeMouseDeltaHandler(fn func(dx, dy float64)) {
	nativeDeltaMu.Lock()
	nativeDeltaCb = fn
	nativeDeltaMu.Unlock()
}

//export goOnNativeMouseDelta
func goOnNativeMouseDelta(dx C.double, dy C.double) {
	nativeDeltaMu.RLock()
	cb := nativeDeltaCb
	nativeDeltaMu.RUnlock()
	if cb != nil {
		cb(float64(dx), float64(dy))
	}
}

func platformLockCursor(nativeWindow unsafe.Pointer) bool {
	if nativeWindow == nil {
		return false
	}
	return C.nativeLockCursorInWindow(nativeWindow) != 0
}

func platformUnlockCursor() {
	C.nativeUnlockCursor()
}
