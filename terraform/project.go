package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/hashicorp/terraform-plugin-sdk/v2/diag"
	"github.com/hashicorp/terraform-plugin-sdk/v2/helper/schema"
	"io"
	"net/http"
	"net/url"
)

type client struct {
	endpoint, token string
	http            *http.Client
}
type project struct {
	ID       string                 `json:"id"`
	Revision int                    `json:"revision"`
	Config   map[string]interface{} `json:"config"`
}

func (c *client) call(ctx context.Context, method, path string, body interface{}, out interface{}) error {
	var b io.Reader
	if body != nil {
		raw, e := json.Marshal(body)
		if e != nil {
			return e
		}
		b = bytes.NewReader(raw)
	}
	req, e := http.NewRequestWithContext(ctx, method, c.endpoint+path, b)
	if e != nil {
		return e
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, e := c.http.Do(req)
	if e != nil {
		return fmt.Errorf("ConsentUI request failed")
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return fmt.Errorf("ConsentUI API returned HTTP %d", res.StatusCode)
	}
	if out != nil {
		if e = json.NewDecoder(io.LimitReader(res.Body, 2<<20)).Decode(out); e != nil {
			return fmt.Errorf("invalid ConsentUI response")
		}
	}
	return nil
}
func parseConfig(s string) (map[string]interface{}, error) {
	var v map[string]interface{}
	e := json.Unmarshal([]byte(s), &v)
	if e != nil || v == nil {
		return nil, fmt.Errorf("config_json must be a JSON object")
	}
	if _, ok := v["revision"]; ok {
		return nil, fmt.Errorf("revision is managed by the provider")
	}
	return v, nil
}
func canonical(s string) string {
	var v interface{}
	if json.Unmarshal([]byte(s), &v) != nil {
		return s
	}
	b, e := json.Marshal(v)
	if e != nil {
		return s
	}
	return string(b)
}
func projectResource() *schema.Resource {
	return &schema.Resource{CreateContext: projectCreate, ReadContext: projectRead, UpdateContext: projectUpdate, DeleteContext: projectDelete, Importer: &schema.ResourceImporter{StateContext: schema.ImportStatePassthroughContext}, Schema: map[string]*schema.Schema{
		"config_json": {Type: schema.TypeString, Required: true, StateFunc: func(v interface{}) string { return canonical(v.(string)) }, ValidateFunc: func(v interface{}, _ string) ([]string, []error) {
			_, e := parseConfig(v.(string))
			if e != nil {
				return nil, []error{e}
			}
			return nil, nil
		}},
		"revision": {Type: schema.TypeInt, Computed: true},
	}}
}
func projectCreate(ctx context.Context, d *schema.ResourceData, m interface{}) diag.Diagnostics {
	c := m.(*client)
	cfg, e := parseConfig(d.Get("config_json").(string))
	if e != nil {
		return diag.FromErr(e)
	}
	var p project
	if e = c.call(ctx, "POST", "/api/projects", cfg, &p); e != nil {
		return diag.FromErr(e)
	}
	if p.ID == "" {
		return diag.Errorf("ConsentUI returned no project ID")
	}
	d.SetId(p.ID)
	d.Set("revision", p.Revision)
	return nil
}
func projectRead(ctx context.Context, d *schema.ResourceData, m interface{}) diag.Diagnostics {
	var list []project
	c := m.(*client)
	if e := c.call(ctx, "GET", "/api/projects", nil, &list); e != nil {
		return diag.FromErr(e)
	}
	for _, p := range list {
		if p.ID == d.Id() {
			d.Set("revision", p.Revision)
			desired, e := parseConfig(d.Get("config_json").(string))
			if e != nil { // import starts without configuration: record the complete server config
				b, _ := json.Marshal(p.Config)
				if e = d.Set("config_json", string(b)); e != nil {
					return diag.FromErr(e)
				}
				return nil
			}
			actual := projectFields(desired, p.Config)
			b, _ := json.Marshal(actual)
			if e = d.Set("config_json", string(b)); e != nil {
				return diag.FromErr(e)
			}
			return nil
		}
	}
	d.SetId("")
	return nil
}

// Restrict refresh to managed fields so server defaults do not create perpetual diffs.
func projectFields(desired, actual interface{}) interface{} {
	switch v := desired.(type) {
	case map[string]interface{}:
		a, ok := actual.(map[string]interface{})
		if !ok {
			return actual
		}
		out := map[string]interface{}{}
		for k, x := range v {
			if y, ok := a[k]; ok {
				out[k] = projectFields(x, y)
			}
		}
		return out
	case []interface{}:
		a, ok := actual.([]interface{})
		if !ok || len(a) != len(v) {
			return actual
		}
		out := make([]interface{}, len(a))
		for i := range a {
			out[i] = projectFields(v[i], a[i])
		}
		return out
	default:
		return actual
	}
}
func projectUpdate(ctx context.Context, d *schema.ResourceData, m interface{}) diag.Diagnostics {
	cfg, e := parseConfig(d.Get("config_json").(string))
	if e != nil {
		return diag.FromErr(e)
	}
	cfg["revision"] = d.Get("revision").(int)
	var p project
	e = m.(*client).call(ctx, "PUT", "/api/projects/"+url.PathEscape(d.Id()), cfg, &p)
	if e != nil {
		return diag.FromErr(e)
	}
	d.Set("revision", p.Revision)
	return nil
}
func projectDelete(ctx context.Context, d *schema.ResourceData, m interface{}) diag.Diagnostics {
	return diag.Errorf("ConsentUI project deletion is unsupported by the API; remove this resource from state with terraform state rm to stop managing it")
}
