package server

import (
	"fmt"
	"net/http"
	"sync"
	"time"
)

// SSEHub manages per-classroom Server-Sent Events subscribers with
// non-blocking slow-client protection and heartbeat keep-alives.
type SSEHub struct {
	mu    sync.RWMutex
	rooms map[string]map[chan string]struct{}
}

func NewSSEHub() *SSEHub {
	return &SSEHub{
		rooms: make(map[string]map[chan string]struct{}),
	}
}

func (h *SSEHub) subscribe(roomID string) chan string {
	ch := make(chan string, 16)
	h.mu.Lock()
	if h.rooms[roomID] == nil {
		h.rooms[roomID] = make(map[chan string]struct{})
	}
	h.rooms[roomID][ch] = struct{}{}
	h.mu.Unlock()
	return ch
}

func (h *SSEHub) unsubscribe(roomID string, ch chan string) {
	h.mu.Lock()
	if set, ok := h.rooms[roomID]; ok {
		delete(set, ch)
		if len(set) == 0 {
			delete(h.rooms, roomID)
		}
	}
	close(ch)
	h.mu.Unlock()
}

// Notify broadcasts an event signal to all active clients in a room.
func (h *SSEHub) Notify(roomID, eventType string) {
	if h == nil || roomID == "" {
		return
	}
	h.mu.RLock()
	set := h.rooms[roomID]
	for ch := range set {
		select {
		case ch <- eventType:
		default:
			// Slow client protection: skip without blocking other subscribers.
		}
	}
	h.mu.RUnlock()
}

func (h *SSEHub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	roomID := r.URL.Query().Get("id")
	if roomID == "" {
		http.Error(w, "missing room id", http.StatusBadRequest)
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	ch := h.subscribe(roomID)
	defer h.unsubscribe(roomID, ch)

	_, _ = fmt.Fprintf(w, "event: connected\ndata: ok\n\n")
	flusher.Flush()

	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-heartbeat.C:
			if _, err := fmt.Fprintf(w, ": ping\n\n"); err != nil {
				return
			}
			flusher.Flush()
		case ev, ok := <-ch:
			if !ok {
				return
			}
			if _, err := fmt.Fprintf(w, "event: update\ndata: %s\n\n", ev); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}
