package store

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	_ "modernc.org/sqlite"
)

type RosterItem struct {
	Num    string `json:"num"`
	Name   string `json:"name"`
	Major  string `json:"major"`
	Status string `json:"status,omitempty"`
	Remark string `json:"remark,omitempty"`
}

type Lesson struct {
	ID       string
	Owner    string
	Title    string
	Ends     int64
	Started  int64
	RoomID   sql.NullString
	Roster   string
	Finished int
}

type MarkRow struct {
	Num    string `json:"num"`
	Name   string `json:"name"`
	TS     int64  `json:"ts"`
	Status string `json:"status"`
	Remark string `json:"remark"`
}

type EventRow struct {
	Kind string          `json:"kind"`
	UID  string          `json:"uid"`
	Num  string          `json:"num"`
	Val  json.RawMessage `json:"val"`
	TS   int64           `json:"ts"`
}

type Store struct {
	DB *sql.DB
}

func Open(path string) (*Store, error) {
	dsn := path
	if path != ":memory:" && !strings.Contains(path, "?") {
		dsn = fmt.Sprintf("%s?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(ON)", path)
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	db.SetConnMaxLifetime(0)

	schema := []string{
		"CREATE TABLE IF NOT EXISTS lessons(id TEXT PRIMARY KEY,owner TEXT,title TEXT,ends INTEGER,started INTEGER)",
		"CREATE TABLE IF NOT EXISTS marks(id TEXT,num TEXT,name TEXT,ts INTEGER,PRIMARY KEY(id,num))",
		"CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY, roster TEXT, finished INTEGER DEFAULT 0)",
		"CREATE TABLE IF NOT EXISTS tickets(id TEXT,num TEXT,secret TEXT,PRIMARY KEY(id,num))",
		"CREATE TABLE IF NOT EXISTS events(id TEXT,kind TEXT,uid TEXT,num TEXT,val TEXT,ts INTEGER,PRIMARY KEY(id,kind,uid,num))",
	}
	for _, stmt := range schema {
		if _, err := db.Exec(stmt); err != nil {
			_ = db.Close()
			return nil, err
		}
	}
	return &Store{DB: db}, nil
}

func (s *Store) Close() error {
	return s.DB.Close()
}

// HashDecimal matches the Node.js SHA-256 decimal-byte format ("12-34-...")
// so existing SQLite databases created by the Node version remain compatible.
func HashDecimal(input string) string {
	sum := sha256.Sum256([]byte(input))
	parts := make([]string, len(sum))
	for i, b := range sum {
		parts[i] = strconv.Itoa(int(b))
	}
	return strings.Join(parts, "-")
}

// Mulberry32 produces the same reproducible [0,1) float as the JS implementation.
func Mulberry32(seed uint32) float64 {
	a := int32(seed) + 0x6d2b79f5
	z := int32(uint32(a^(int32(uint32(a)>>15))) * uint32(a|1))
	z ^= z + int32(uint32(z^(int32(uint32(z)>>7)))*uint32(z|61))
	return float64(uint32(z^(int32(uint32(z)>>14)))) / 4294967296.0
}

func RandomUUID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%s-%s-%s-%s-%s",
		hex.EncodeToString(b[0:4]),
		hex.EncodeToString(b[4:6]),
		hex.EncodeToString(b[6:8]),
		hex.EncodeToString(b[8:10]),
		hex.EncodeToString(b[10:16]),
	)
}

func RandomSeed() uint32 {
	var b [4]byte
	_, _ = rand.Read(b[:])
	return binary.LittleEndian.Uint32(b[:])
}

func (s *Store) GetLesson(id string) (*Lesson, error) {
	row := s.DB.QueryRow(`
		SELECT l.id, l.owner, l.title, l.ends, l.started,
		       r.id, COALESCE(r.roster, '[]'), COALESCE(r.finished, 0)
		FROM lessons l
		LEFT JOIN rooms r ON r.id = l.id
		WHERE l.id = ?
	`, id)
	var l Lesson
	err := row.Scan(&l.ID, &l.Owner, &l.Title, &l.Ends, &l.Started, &l.RoomID, &l.Roster, &l.Finished)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &l, nil
}

func (s *Store) ListEvents(id string) ([]EventRow, error) {
	rows, err := s.DB.Query(`SELECT kind, uid, num, val, ts FROM events WHERE id = ? ORDER BY rowid`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []EventRow
	for rows.Next() {
		var e EventRow
		var val string
		if err := rows.Scan(&e.Kind, &e.UID, &e.Num, &val, &e.TS); err != nil {
			return nil, err
		}
		e.Val = json.RawMessage(val)
		out = append(out, e)
	}
	return out, rows.Err()
}

func (s *Store) AddEvent(id, kind string, value any, num, uid string, ts int64) (int64, error) {
	if uid == "" {
		uid = RandomUUID()
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return 0, err
	}
	res, err := s.DB.Exec(`INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?)`, id, kind, uid, num, string(raw), ts)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

func (s *Store) ListMarks(id string) ([]MarkRow, error) {
	rows, err := s.DB.Query(`SELECT num, name, ts FROM marks WHERE id = ? ORDER BY ts DESC`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []MarkRow
	for rows.Next() {
		var r MarkRow
		if err := rows.Scan(&r.Num, &r.Name, &r.TS); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
