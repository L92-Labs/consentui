package main

import (
	"context"
	"encoding/json"
	"github.com/hashicorp/terraform-plugin-sdk/v2/helper/schema"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestProviderValid(t *testing.T) {
	if err := Provider().InternalValidate(); err != nil {
		t.Fatal(err)
	}
	if _, ok := Provider().Schema["token"]; ok {
		t.Fatal("credential must not be in provider schema")
	}
}
func TestLifecycle(t *testing.T) {
	var p project
	requests := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests = append(requests, r.Method+" "+r.URL.Path)
		if r.Header.Get("Authorization") != "Bearer secret" {
			t.Error("missing authentication")
		}
		switch r.Method {
		case "POST":
			json.NewDecoder(r.Body).Decode(&p.Config)
			p.ID = "a-b"
			p.Revision = 1
			w.WriteHeader(201)
			json.NewEncoder(w).Encode(p)
		case "GET":
			json.NewEncoder(w).Encode([]project{p})
		case "PUT":
			var cfg map[string]interface{}
			json.NewDecoder(r.Body).Decode(&cfg)
			if cfg["revision"] != float64(p.Revision) {
				w.WriteHeader(409)
				return
			}
			delete(cfg, "revision")
			p.Config = cfg
			p.Revision++
			json.NewEncoder(w).Encode(p)
		default:
			t.Error("unexpected method")
		}
	}))
	defer server.Close()
	c := &client{endpoint: server.URL, token: "secret", http: server.Client()}
	r := projectResource()
	d := schema.TestResourceDataRaw(t, r.Schema, map[string]interface{}{"config_json": `{"name":"one"}`})
	if x := projectCreate(context.Background(), d, c); x.HasError() {
		t.Fatal(x)
	}
	if d.Id() != "a-b" || d.Get("revision").(int) != 1 {
		t.Fatal("bad create")
	}
	p.Config["extra_default"] = "default"
	p.Config["name"] = "remote"
	if x := projectRead(context.Background(), d, c); x.HasError() {
		t.Fatal(x)
	}
	if d.Get("config_json") != `{"name":"remote"}` {
		t.Fatalf("unexpected refresh %s", d.Get("config_json"))
	}
	d.Set("config_json", `{"name":"two"}`)
	if x := projectUpdate(context.Background(), d, c); x.HasError() {
		t.Fatal(x)
	}
	if p.Config["name"] != "two" || p.Revision != 2 {
		t.Fatal("bad update")
	}
	before := len(requests)
	if x := projectDelete(context.Background(), d, c); !x.HasError() {
		t.Fatal("delete must fail")
	}
	if len(requests) != before || d.Id() == "" {
		t.Fatal("delete mutated remote or state")
	}
}
func TestConflict(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(409) }))
	defer s.Close()
	c := &client{endpoint: s.URL, token: "secret", http: s.Client()}
	d := schema.TestResourceDataRaw(t, projectResource().Schema, map[string]interface{}{"config_json": `{}`})
	d.SetId("abc")
	if x := projectUpdate(context.Background(), d, c); !x.HasError() {
		t.Fatal("expected conflict")
	}
}
