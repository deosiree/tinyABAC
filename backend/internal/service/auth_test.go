package service

import (
	"testing"

	"tinyabac/internal/model"
)

func TestUserAndDocumentAttributeMaps(t *testing.T) {
	u := &model.User{
		BaseModel:  model.BaseModel{ID: 11},
		TenantID:   1,
		Username:   "east_fin_jr",
		Department: "finance",
		Region:     "east",
		Level:      1,
		Clearance:  "internal",
		IsAdmin:    false,
		MFAEnabled: false,
		Attributes: model.JSONMap{"cost_center": "EAST-FIN"},
	}
	sm := u.ToSubjectMap()
	if sm["region"] != "east" || sm["department"] != "finance" || sm["cost_center"] != "EAST-FIN" || sm["id"] != uint64(11) {
		t.Fatalf("unexpected subject map: %+v", sm)
	}

	d := &model.Document{
		TenantModel:    model.TenantModel{BaseModel: model.BaseModel{ID: 21}, TenantID: 1},
		DocType:        "expense",
		Department:     "finance",
		Region:         "east",
		Classification: "internal",
		Amount:         4800,
		Status:         "pending",
		OwnerID:        11,
		Attributes:     model.JSONMap{"project": "EAST-OPS"},
	}
	rm := d.ToResourceMap()
	if rm["type"] != "expense" || rm["amount"] != 4800.0 || rm["owner_id"] != uint64(11) || rm["project"] != "EAST-OPS" {
		t.Fatalf("unexpected resource map: %+v", rm)
	}
}
