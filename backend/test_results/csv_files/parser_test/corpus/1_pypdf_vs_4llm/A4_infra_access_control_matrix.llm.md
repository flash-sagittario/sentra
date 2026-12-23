## **NORTHLANE SOFTWARE INC.** 

# **INFRASTRUCTURE ACCESS CONTROL MATRIX & RBAC GOVERNANCE** 

|**Document ID**|ADM-A4-2026|
|---|---|
|**Effective Date**|January 1, 2026|
|**Document Owner**|Sam Okafor, Director of Security|
|**Approved By**|Priya Nathan (VP of Engineering)|
|**Classification**|Internal / Security Operational Matrix|



### **1.0 ROLE-BASED ACCESS CONTROL (RBAC) TIERING** 

1.1. Production infrastructure access for Northlane Insights is restricted under least-privilege principles managed by Sam Okafor, Director of Security, and requires hardware MFA authentication. 

|**Role Tier**|**AWS Infrastructure**|**Production Database**|**Okta Admin**|
|---|---|---|---|
|**L3-L4 Staff Eng**|Read / Staging Only|No Access|No Access|
|**L5-L6 Sr Eng / Lead**|Scoped Deploy Access|Read-Only Replica|No Access|
|**Security Admin (Sam Okafor)**|Full IAM Admin|Full Audit Access|Super Admin|



