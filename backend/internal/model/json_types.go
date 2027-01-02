package model

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
)

// JSONMap 用于在 PostgreSQL JSONB 列中存取可扩展属性字典。
type JSONMap map[string]any

func (m JSONMap) Value() (driver.Value, error) {
	if m == nil {
		return "{}", nil
	}
	b, err := json.Marshal(m)
	if err != nil {
		return nil, err
	}
	return string(b), nil
}

func (m *JSONMap) Scan(value any) error {
	if value == nil {
		*m = JSONMap{}
		return nil
	}
	bytes, err := toBytes(value)
	if err != nil {
		return err
	}
	if len(bytes) == 0 {
		*m = JSONMap{}
		return nil
	}
	var out map[string]any
	if err := json.Unmarshal(bytes, &out); err != nil {
		return err
	}
	if out == nil {
		out = map[string]any{}
	}
	*m = JSONMap(out)
	return nil
}

// StringSlice 用于在 PostgreSQL JSONB 列中存取字符串列表（如策略 Actions）。
type StringSlice []string

func (s StringSlice) Value() (driver.Value, error) {
	if s == nil {
		return "[]", nil
	}
	b, err := json.Marshal(s)
	if err != nil {
		return nil, err
	}
	return string(b), nil
}

func (s *StringSlice) Scan(value any) error {
	if value == nil {
		*s = StringSlice{}
		return nil
	}
	bytes, err := toBytes(value)
	if err != nil {
		return err
	}
	if len(bytes) == 0 {
		*s = StringSlice{}
		return nil
	}
	var out []string
	if err := json.Unmarshal(bytes, &out); err != nil {
		return err
	}
	*s = StringSlice(out)
	return nil
}

// PolicyCondition 定义单条 ABAC 属性判定条件。
// 支持静态值比较（Value）与跨属性动态比较（ValueRef，如 subject.region == resource.region）。
type PolicyCondition struct {
	Field    string `json:"field"`               // 如 subject.region / resource.amount / env.network
	Operator string `json:"operator"`            // eq, neq, gt, gte, lt, lte, in, not_in, contains
	Value    any    `json:"value,omitempty"`     // 静态字面量，如 10000 或 ["confidential","secret"]
	ValueRef string `json:"value_ref,omitempty"` // 动态引用另一侧属性，如 resource.region / subject.id
}

// PolicyConditions 用于在 PostgreSQL JSONB 列中存取策略条件列表。
type PolicyConditions []PolicyCondition

func (c PolicyConditions) Value() (driver.Value, error) {
	if c == nil {
		return "[]", nil
	}
	b, err := json.Marshal(c)
	if err != nil {
		return nil, err
	}
	return string(b), nil
}

func (c *PolicyConditions) Scan(value any) error {
	if value == nil {
		*c = PolicyConditions{}
		return nil
	}
	bytes, err := toBytes(value)
	if err != nil {
		return err
	}
	if len(bytes) == 0 {
		*c = PolicyConditions{}
		return nil
	}
	var out []PolicyCondition
	if err := json.Unmarshal(bytes, &out); err != nil {
		return err
	}
	*c = PolicyConditions(out)
	return nil
}

func toBytes(value any) ([]byte, error) {
	switch v := value.(type) {
	case []byte:
		return v, nil
	case string:
		return []byte(v), nil
	default:
		return nil, fmt.Errorf("unsupported json scan type: %T", value)
	}
}
