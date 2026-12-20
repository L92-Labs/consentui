___INFO___

{
  "type": "TAG",
  "id": "cvt_temp_public_id",
  "version": 1,
  "securityGroups": [],
  "displayName": "ConsentUI consent state",
  "description": "Deny by default and update Google consent on a ConsentUI choice.",
  "containerContexts": [
    "WEB"
  ]
}

___TEMPLATE_PARAMETERS___

[
  {
    "type": "SELECT",
    "name": "mode",
    "displayName": "Action",
    "selectItems": [
      {
        "value": "default",
        "displayValue": "Deny by default"
      },
      {
        "value": "update",
        "displayValue": "Update from data layer"
      }
    ],
    "simpleValueType": true,
    "defaultValue": "default"
  },
  {
    "type": "TEXT",
    "name": "analytics",
    "displayName": "Data layer variable for analytics",
    "simpleValueType": true,
    "enablingConditions": [
      {
        "paramName": "mode",
        "paramValue": "update",
        "type": "EQUALS"
      }
    ]
  },
  {
    "type": "TEXT",
    "name": "marketing",
    "displayName": "Data layer variable for marketing",
    "simpleValueType": true,
    "enablingConditions": [
      {
        "paramName": "mode",
        "paramValue": "update",
        "type": "EQUALS"
      }
    ]
  },
  {
    "type": "TEXT",
    "name": "preferences",
    "displayName": "Data layer variable for preferences",
    "simpleValueType": true,
    "enablingConditions": [
      {
        "paramName": "mode",
        "paramValue": "update",
        "type": "EQUALS"
      }
    ]
  }
]

___SANDBOXED_JS_FOR_WEB_TEMPLATE___

const deny = require('setDefaultConsentState');
const update = require('updateConsentState');
const updating = data.mode === 'update';
const state = value => updating && value === true ? 'granted' : 'denied';
const consent = {
  analytics_storage: state(data.analytics),
  functionality_storage: state(data.preferences),
  ad_storage: state(data.marketing),
  ad_user_data: state(data.marketing),
  ad_personalization: state(data.marketing)
};
if (updating) {
  update(consent);
} else {
  deny(consent);
}
data.gtmOnSuccess();

___WEB_PERMISSIONS___

[
  {
    "instance": {
      "key": {
        "publicId": "access_consent",
        "versionId": "1"
      },
      "param": [
        {
          "key": "consentTypes",
          "value": {
            "type": 2,
            "listItem": [
              {
                "type": 3,
                "mapKey": [
                  {
                    "type": 1,
                    "string": "consentType"
                  },
                  {
                    "type": 1,
                    "string": "read"
                  },
                  {
                    "type": 1,
                    "string": "write"
                  }
                ],
                "mapValue": [
                  {
                    "type": 1,
                    "string": "analytics_storage"
                  },
                  {
                    "type": 8,
                    "boolean": false
                  },
                  {
                    "type": 8,
                    "boolean": true
                  }
                ]
              },
              {
                "type": 3,
                "mapKey": [
                  {
                    "type": 1,
                    "string": "consentType"
                  },
                  {
                    "type": 1,
                    "string": "read"
                  },
                  {
                    "type": 1,
                    "string": "write"
                  }
                ],
                "mapValue": [
                  {
                    "type": 1,
                    "string": "functionality_storage"
                  },
                  {
                    "type": 8,
                    "boolean": false
                  },
                  {
                    "type": 8,
                    "boolean": true
                  }
                ]
              },
              {
                "type": 3,
                "mapKey": [
                  {
                    "type": 1,
                    "string": "consentType"
                  },
                  {
                    "type": 1,
                    "string": "read"
                  },
                  {
                    "type": 1,
                    "string": "write"
                  }
                ],
                "mapValue": [
                  {
                    "type": 1,
                    "string": "ad_storage"
                  },
                  {
                    "type": 8,
                    "boolean": false
                  },
                  {
                    "type": 8,
                    "boolean": true
                  }
                ]
              },
              {
                "type": 3,
                "mapKey": [
                  {
                    "type": 1,
                    "string": "consentType"
                  },
                  {
                    "type": 1,
                    "string": "read"
                  },
                  {
                    "type": 1,
                    "string": "write"
                  }
                ],
                "mapValue": [
                  {
                    "type": 1,
                    "string": "ad_user_data"
                  },
                  {
                    "type": 8,
                    "boolean": false
                  },
                  {
                    "type": 8,
                    "boolean": true
                  }
                ]
              },
              {
                "type": 3,
                "mapKey": [
                  {
                    "type": 1,
                    "string": "consentType"
                  },
                  {
                    "type": 1,
                    "string": "read"
                  },
                  {
                    "type": 1,
                    "string": "write"
                  }
                ],
                "mapValue": [
                  {
                    "type": 1,
                    "string": "ad_personalization"
                  },
                  {
                    "type": 8,
                    "boolean": false
                  },
                  {
                    "type": 8,
                    "boolean": true
                  }
                ]
              }
            ]
          }
        }
      ]
    },
    "isRequired": true
  }
]

___TESTS___

scenarios: []
