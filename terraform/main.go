package main

import (
	"context"
	"github.com/hashicorp/terraform-plugin-sdk/v2/diag"
	"github.com/hashicorp/terraform-plugin-sdk/v2/helper/schema"
	"github.com/hashicorp/terraform-plugin-sdk/v2/plugin"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

func main() { plugin.Serve(&plugin.ServeOpts{ProviderFunc: Provider}) }
func Provider() *schema.Provider {
	return &schema.Provider{Schema: map[string]*schema.Schema{"endpoint": {Type: schema.TypeString, Optional: true, Default: "https://consentui-beta.loiu92.workers.dev"}}, ResourcesMap: map[string]*schema.Resource{"consentui_project": projectResource()}, ConfigureContextFunc: func(ctx context.Context, d *schema.ResourceData) (interface{}, diag.Diagnostics) {
		token := os.Getenv("CONSENTUI_WORKSPACE_KEY")
		if token == "" {
			return nil, diag.Errorf("CONSENTUI_WORKSPACE_KEY environment variable is required")
		}
		endpoint := strings.TrimRight(d.Get("endpoint").(string), "/")
		u, e := url.Parse(endpoint)
		if e != nil || u.Host == "" || (u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"))) || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
			return nil, diag.Errorf("endpoint must be an HTTPS origin (HTTP allowed for localhost)")
		}
		return &client{endpoint: endpoint, token: token, http: &http.Client{Timeout: 30 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
	}}
}
