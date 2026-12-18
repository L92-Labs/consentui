# ConsentUI Terraform provider

This source implements `consentui_project` using the workspace project API. Build with `go build -o terraform-provider-consentui`, then install the binary as a [local provider](https://developer.hashicorp.com/terraform/cli/config/config-file#development-overrides-for-provider-developers) under a development override. This is not a published registry provider.

Set `CONSENTUI_WORKSPACE_KEY` in the provider process environment. The provider does not accept credentials in configuration or store the key in Terraform state. Protect state anyway: project configuration may contain site details. `endpoint` defaults to the hosted service; HTTPS is required except for localhost.

```hcl
terraform {
  required_providers {
    consentui = { source = "l92-labs/consentui" }
  }
}
provider "consentui" {}
resource "consentui_project" "site" {
  config_json = jsonencode({
    name = "Shop"
    origin = "https://example.com"
    privacyUrl = "https://example.com/privacy"
    vendors = "Analytics provider"
    locale = "en"
    position = "left"
    theme = "auto"
    purposes = ["analytics"]
    expiresInDays = 90
  })
}
```

`config_json` is the full API configuration, using API field names. Updates replace configuration, so include all custom fields you want to retain. Refresh tracks fields present in configuration; omitted server defaults do not produce drift. `revision` is computed and sent on update; a concurrent change or approval policy can produce HTTP 409. Refresh and reconcile before retrying. Existing projects can be imported using `terraform import consentui_project.site UUID`; make the configuration match the imported project.

The API has no project deletion endpoint. Destroy returns an error and keeps the resource in state; use `terraform state rm consentui_project.site` to stop management without deleting the project. This also means replacements require explicit state management.

Run `go test ./...` in this directory.
