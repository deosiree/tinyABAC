package abac

import (
	"fmt"
	"math"
	"reflect"
	"sort"
	"strings"

	"tinyabac/internal/model"
)

// Request 描述一次完整的 ABAC 四维授权评估请求（Subject × Resource × Action × Environment）。
type Request struct {
	Subject      map[string]any `json:"subject"`
	ResourceType string         `json:"resource_type"`
	Resource     map[string]any `json:"resource"`
	Action       string         `json:"action"`
	Env          map[string]any `json:"env"`
}

// ConditionTrace 记录单条条件的求值明细，供策略沙箱与 403 排障使用。
type ConditionTrace struct {
	Field    string `json:"field"`
	Operator string `json:"operator"`
	Expected any    `json:"expected"`
	ValueRef string `json:"value_ref,omitempty"`
	Actual   any    `json:"actual"`
	Matched  bool   `json:"matched"`
}

// PolicyTrace 记录单条候选策略的匹配过程。
type PolicyTrace struct {
	PolicyID        uint64           `json:"policy_id"`
	PolicyCode      string           `json:"policy_code"`
	PolicyName      string           `json:"policy_name"`
	Effect          string           `json:"effect"`
	Priority        int              `json:"priority"`
	ConditionLogic  string           `json:"condition_logic"`
	Matched         bool             `json:"matched"`
	ConditionTraces []ConditionTrace `json:"condition_traces"`
}

// Decision 是 PDP 返回的可解释决策结果。
type Decision struct {
	Allowed           bool          `json:"allowed"`
	Effect            string        `json:"effect"` // allow | deny | default_deny
	MatchedPolicyCode string        `json:"matched_policy_code,omitempty"`
	MatchedPolicyName string        `json:"matched_policy_name,omitempty"`
	Reason            string        `json:"reason"`
	Evaluations       []PolicyTrace `json:"evaluations"`
}

// Evaluate 使用 deny-overrides（显式拒绝优先，默认拒绝）组合算法评估 ABAC 策略集合。
func Evaluate(policies []model.Policy, req Request) Decision {
	candidates := make([]model.Policy, 0, len(policies))
	for _, p := range policies {
		if !p.Enabled {
			continue
		}
		if !matchResourceType(p.ResourceType, req.ResourceType) {
			continue
		}
		if !matchAction(p.Actions, req.Action) {
			continue
		}
		candidates = append(candidates, p)
	}

	// 按优先级从高到低排序，同优先级按 ID 升序保证确定性
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].Priority != candidates[j].Priority {
			return candidates[i].Priority > candidates[j].Priority
		}
		return candidates[i].ID < candidates[j].ID
	})

	ctxData := map[string]any{
		"subject":  nonNilMap(req.Subject),
		"resource": nonNilMap(req.Resource),
		"env":      nonNilMap(req.Env),
		"action":   req.Action,
	}

	traces := make([]PolicyTrace, 0, len(candidates))
	var matchedDeny *model.Policy
	var matchedAllow *model.Policy

	for i := range candidates {
		p := candidates[i]
		logic := strings.ToUpper(strings.TrimSpace(p.ConditionLogic))
		if logic != model.LogicOR {
			logic = model.LogicAND
		}

		matched, condTraces := evalConditions(p.Conditions, logic, ctxData)
		traces = append(traces, PolicyTrace{
			PolicyID:        p.ID,
			PolicyCode:      p.Code,
			PolicyName:      p.Name,
			Effect:          p.Effect,
			Priority:        p.Priority,
			ConditionLogic:  logic,
			Matched:         matched,
			ConditionTraces: condTraces,
		})

		if !matched {
			continue
		}
		if p.Effect == model.EffectDeny && matchedDeny == nil {
			matchedDeny = &candidates[i]
		}
		if p.Effect == model.EffectAllow && matchedAllow == nil {
			matchedAllow = &candidates[i]
		}
	}

	// 1. Explicit Deny Overrides Allow
	if matchedDeny != nil {
		return Decision{
			Allowed:           false,
			Effect:            model.EffectDeny,
			MatchedPolicyCode: matchedDeny.Code,
			MatchedPolicyName: matchedDeny.Name,
			Reason:            fmt.Sprintf("命中显式拒绝策略 [%s] %s", matchedDeny.Code, matchedDeny.Name),
			Evaluations:       traces,
		}
	}

	// 2. Allow if any allow policy matched
	if matchedAllow != nil {
		return Decision{
			Allowed:           true,
			Effect:            model.EffectAllow,
			MatchedPolicyCode: matchedAllow.Code,
			MatchedPolicyName: matchedAllow.Name,
			Reason:            fmt.Sprintf("命中允许策略 [%s] %s", matchedAllow.Code, matchedAllow.Name),
			Evaluations:       traces,
		}
	}

	// 3. Default Deny
	return Decision{
		Allowed:     false,
		Effect:      "default_deny",
		Reason:      fmt.Sprintf("未命中任何允许策略（默认拒绝：%s:%s）", req.ResourceType, req.Action),
		Evaluations: traces,
	}
}

func matchResourceType(policyType, reqType string) bool {
	return policyType == "*" || policyType == reqType
}

func matchAction(actions []string, reqAction string) bool {
	for _, a := range actions {
		if a == "*" || a == reqAction {
			return true
		}
	}
	return false
}

func evalConditions(conds []model.PolicyCondition, logic string, ctxData map[string]any) (bool, []ConditionTrace) {
	if len(conds) == 0 {
		return true, []ConditionTrace{}
	}

	traces := make([]ConditionTrace, 0, len(conds))
	allMatched := true
	anyMatched := false

	for _, c := range conds {
		actual, actualOK := resolveAttr(ctxData, c.Field)
		var expected any
		expectedOK := true
		if c.ValueRef != "" {
			expected, expectedOK = resolveAttr(ctxData, c.ValueRef)
		} else {
			expected = c.Value
		}

		matched := false
		if actualOK && expectedOK {
			matched = evalOperator(c.Operator, actual, expected)
		}

		traces = append(traces, ConditionTrace{
			Field:    c.Field,
			Operator: c.Operator,
			Expected: expected,
			ValueRef: c.ValueRef,
			Actual:   actual,
			Matched:  matched,
		})

		if matched {
			anyMatched = true
		} else {
			allMatched = false
		}
	}

	if logic == model.LogicOR {
		return anyMatched, traces
	}
	return allMatched, traces
}

// resolveAttr 按点分路径提取嵌套属性值（如 subject.region / resource.amount / env.hour）。
func resolveAttr(root map[string]any, path string) (any, bool) {
	parts := strings.Split(strings.TrimSpace(path), ".")
	if len(parts) == 0 || parts[0] == "" {
		return nil, false
	}
	var curr any = root
	for _, part := range parts {
		switch m := curr.(type) {
		case map[string]any:
			v, ok := m[part]
			if !ok {
				return nil, false
			}
			curr = v
		case model.JSONMap:
			v, ok := m[part]
			if !ok {
				return nil, false
			}
			curr = v
		default:
			return nil, false
		}
	}
	return curr, true
}

func evalOperator(op string, actual, expected any) bool {
	switch strings.ToLower(strings.TrimSpace(op)) {
	case "eq":
		return valuesEqual(actual, expected)
	case "neq":
		return !valuesEqual(actual, expected)
	case "gt":
		a, b, ok := toFloatPair(actual, expected)
		return ok && a > b
	case "gte":
		a, b, ok := toFloatPair(actual, expected)
		return ok && a >= b
	case "lt":
		a, b, ok := toFloatPair(actual, expected)
		return ok && a < b
	case "lte":
		a, b, ok := toFloatPair(actual, expected)
		return ok && a <= b
	case "in":
		return sliceContains(expected, actual)
	case "not_in":
		return !sliceContains(expected, actual)
	case "contains":
		if s, ok := actual.(string); ok {
			if sub, ok2 := expected.(string); ok2 {
				return strings.Contains(s, sub)
			}
		}
		return sliceContains(actual, expected)
	default:
		return false
	}
}

func valuesEqual(a, b any) bool {
	if fa, fb, ok := toFloatPair(a, b); ok {
		return math.Abs(fa-fb) < 1e-9
	}
	if ba, ok1 := a.(bool); ok1 {
		if bb, ok2 := b.(bool); ok2 {
			return ba == bb
		}
	}
	if sa, ok1 := a.(string); ok1 {
		if sb, ok2 := b.(string); ok2 {
			return sa == sb
		}
	}
	return reflect.DeepEqual(a, b)
}

func toFloatPair(a, b any) (float64, float64, bool) {
	fa, ok1 := toFloat(a)
	fb, ok2 := toFloat(b)
	return fa, fb, ok1 && ok2
}

func toFloat(v any) (float64, bool) {
	switch n := v.(type) {
	case int:
		return float64(n), true
	case int8:
		return float64(n), true
	case int16:
		return float64(n), true
	case int32:
		return float64(n), true
	case int64:
		return float64(n), true
	case uint:
		return float64(n), true
	case uint8:
		return float64(n), true
	case uint16:
		return float64(n), true
	case uint32:
		return float64(n), true
	case uint64:
		return float64(n), true
	case float32:
		return float64(n), true
	case float64:
		return n, true
	default:
		return 0, false
	}
}

func sliceContains(container, item any) bool {
	if container == nil {
		return false
	}
	rv := reflect.ValueOf(container)
	if rv.Kind() != reflect.Slice && rv.Kind() != reflect.Array {
		return false
	}
	for i := 0; i < rv.Len(); i++ {
		if valuesEqual(rv.Index(i).Interface(), item) {
			return true
		}
	}
	return false
}

func nonNilMap(m map[string]any) map[string]any {
	if m == nil {
		return map[string]any{}
	}
	return m
}
