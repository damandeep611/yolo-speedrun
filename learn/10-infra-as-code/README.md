# Week 10: Infrastructure as code

## Mission

Build a complete AWS environment (networking, permissions, a server, a database and a static site) entirely in Terraform, so that one command creates it and one command destroys it.

This is the first week of the backend-and-infrastructure direction. The junior way to use AWS is clicking through the console until something works, then never being able to recreate it. The senior way is infrastructure written as code: reviewed, versioned, repeatable, and easy to tear down.

## What you'll have at the end

- `infra/`: a Terraform project with modules for networking, compute, database and static hosting
- A dev environment you can create and destroy in minutes
- An architecture diagram that matches the code exactly
- `COST.md`: what each resource costs, and what you deliberately avoided
- The ability to explain each concept below in 60-90 seconds

## Before you start: money and safety

This and Week 11 are where most of your AWS credits will be used. Before anything else:

- [ ] AWS Budget with alerts at $10, $25 and $50 exists (from the plan's guardrails)
- [ ] Check when your credits expire
- [ ] You log in as an IAM Identity Center user or a non-root IAM user with MFA, never the root account
- [ ] You run `terraform destroy` at the end of every session unless you've decided otherwise, and check the Billing page

Things that bill by the hour even when idle, and that this week avoids or uses briefly: **NAT gateways** (the classic surprise bill), **public IPv4 addresses**, **load balancers**, **RDS instances**. Use the AWS Pricing Calculator before creating anything you're unsure about. Free tier rules for new accounts changed in 2025, so check what applies to your account rather than trusting older tutorials.

## Setup

- Terraform (current version) or OpenTofu, the AWS CLI v2 with a named profile (`aws configure sso`), `tflint`
- A region close to you, used consistently
- Excalidraw for the architecture diagram

## How the week flows

```
1 Cloud mental model + IAM (start here)
        │
        └─► 2 Terraform basics ─► 3 Remote state ─► 4 Networking (VPC) ─► 5 Compute (EC2)
                                                                               │
                                     6 Database (RDS) ◄────────────────────────┘
                                                │
                                     7 Modules and environments
                                     8 Static site in code (Week 7's S3 + CloudFront)
                                     9 Policy and cost checks (stretch)
                                    10 Import and drift (stretch)
```

**Core:** 1-8. **Stretch:** 9 and 10.

---

## 1. Cloud mental model and IAM (core, start here)

**Understand:** a region is a geographic area; availability zones are separate data centers inside it. Everything in AWS is an API call, and IAM decides who may make which call on which resource.

**Build, by hand in the console first** (once, to see the pieces, before automating):

- Explore IAM: users vs roles vs policies. Read one AWS-managed policy and one you write yourself.
- Write a policy allowing read-only access to one specific S3 bucket. Test it with the IAM Policy Simulator, then for real with a separate CLI profile.
- Create a role that an EC2 instance can assume, and explain the difference between the role's trust policy (who can assume it) and its permissions policy (what it can do).

**Junior trap:** use the root account or an `AdministratorAccess` user with long-lived keys for everything, and `"Action": "*"`, `"Resource": "*"` in policies.

**Why it bites:** one leaked key or one bug in a script can delete or expose everything, or run up a huge bill. Leaked AWS keys are found and abused by bots within minutes of being pushed to a public repo.

**Senior way:** humans log in through single sign-on with MFA, machines use roles with short-lived credentials (like Week 4's OIDC), and every policy grants the smallest set of actions on specific resources.

## 2. Terraform basics (core)

**Understand:** Terraform compares what your code describes with what exists (tracked in its state file), shows the difference as a plan, and applies only that difference.

**Build:**

- Start tiny: one S3 bucket with versioning and public access blocked
- `terraform init`, `fmt`, `validate`, `plan`, `apply`, `destroy`: read every plan line before approving
- Variables (with types and validation), outputs, locals, and default tags on every resource (`project`, `env`, `owner`) so costs can be traced later
- Change one setting, read the plan, apply. Change a setting that forces replacement and notice the `-/+` in the plan.
- Pin the provider version in `required_providers`

**Junior trap:** apply without reading the plan, hard-code everything, no version pins.

**Why it bites:** plans show deletions and replacements; skipping them is how databases get destroyed by accident. Unpinned providers change behavior between runs.

**Senior way:** read every plan (in a team, plans are reviewed in pull requests), pin versions, parameterize what differs between environments, and tag everything.

**Reps:** write the S3 bucket resource with versioning, encryption and public access blocked from a blank file.

## 3. Remote state (core)

**Understand:** the state file is Terraform's memory of what it manages. It can contain secrets, and two people applying at once with separate copies of it corrupts things.

**Build:**

- An S3 bucket for state with versioning and encryption, created once by a small separate bootstrap configuration
- Move your project to the S3 backend with locking (recent Terraform versions support locking with S3 alone; check the docs for your version, since older guides use a DynamoDB table)
- Run `apply` in two terminals at once and watch the second one wait for the lock

**Junior trap:** state on your laptop, committed to git, or shared by copying files.

**Why it bites:** a lost laptop means Terraform no longer knows what exists. State in git leaks secrets. Two copies of state lead to duplicated or destroyed resources.

**Senior way:** remote, encrypted, versioned, locked state, with access limited to the people and pipelines that apply changes.

## 4. Networking: the VPC (core)

**Understand:** a VPC is your private network in AWS. Subnets split it across availability zones; route tables decide where traffic goes; an internet gateway connects public subnets to the internet; security groups are stateful firewalls around each resource.

**Build:**

- A VPC with public and private subnets across two availability zones
- An internet gateway and route tables for the public subnets
- **No NAT gateway.** Instead, decide how private resources reach AWS services they need (VPC endpoints for S3 and Systems Manager) and record the cost reasoning in `COST.md`.
- Security groups that reference each other (the database allows traffic only from the app's security group, not from IP ranges)
- Draw the network in Excalidraw: every subnet, route and security group rule

**Junior trap:** everything in public subnets with `0.0.0.0/0` open on every port, or a NAT gateway per availability zone "because the tutorial did it."

**Why it bites:** open security groups expose databases and admin ports to the internet, where scanners find them within hours. NAT gateways bill by the hour and per gigabyte, and can quietly cost more than everything else in a small project.

**Senior way:** private by default, the smallest possible openings, security groups that reference each other, and every always-on cost justified.

**Break it:** try to connect to the database from your laptop and from the app server, and explain from the security groups and routes why one works and one doesn't.

## 5. Compute: EC2 (core)

**Build:**

- A small instance in a public subnet (to avoid NAT costs this week), with an instance role allowing only Systems Manager access and reading its own `/app/dev/*` parameters
- `user_data` that installs Docker and starts your Week 8 job board container (or any earlier app), pulling configuration from Parameter Store (Week 5)
- **No SSH:** port 22 closed, and you connect with Systems Manager Session Manager instead
- Security group: only ports 80 and 443 open to the world
- Output the instance's public address, and visit the app

**Junior trap:** SSH open to the world with a key pair shared over chat, configuring the server by hand after it starts, secrets in `user_data`.

**Why it bites:** open SSH is constantly attacked. Hand-configured servers can't be recreated. `user_data` can be read by anyone with access to the instance's metadata.

**Senior way:** servers are disposable and configured by code at boot, access goes through audited Session Manager, and secrets come from a store at runtime.

**Break it:** destroy and recreate the instance and confirm the app comes back with no manual steps.

## 6. Database: RDS (core)

**Build:**

- A small Postgres RDS instance in the private subnets, with a DB subnet group
- The master password generated and stored by AWS (Secrets Manager integration) or written to Parameter Store, never in your Terraform code or variables files
- Security group allowing access only from the app's security group
- Automated backups on, with a short retention for dev; deletion protection off for dev and on for anything real (and record why)
- Connect the EC2 app to it and run your migrations

**Junior trap:** a publicly accessible database, the password in `terraform.tfvars` committed to git, no backups.

**Why it bites:** public databases get attacked constantly. Passwords in code end up in git history and in Terraform state. No backups means one mistake is permanent.

**Senior way:** private database, generated secrets kept outside code, backups and deletion protection matched to how much the data matters.

**Cost:** RDS bills by the hour while running. Destroy it at the end of every session (or stop it if you'll be back the next day; check that stopped instances restart automatically after a few days).

## 7. Modules and environments (core)

**Understand:** modules are reusable pieces of Terraform; environments (dev, staging, production) are separate instances of the same pieces with different settings.

**Build:**

- Refactor into modules: `network`, `app`, `database`, `static_site`
- An `envs/dev/` folder that calls them with small, cheap settings, and an `envs/prod/` folder with production-like settings that you plan but don't apply
- Run `terraform plan` for prod and read what it would create and cost

**Junior trap:** one giant `main.tf`, or copy-pasting the whole project per environment.

**Why it bites:** one giant file is impossible to review. Copies drift: a fix made in dev never reaches production.

**Senior way:** small modules with clear inputs and outputs, environments as thin configurations, separate state per environment, and (in real companies) separate AWS accounts per environment.

**Read real code:** read the `terraform-aws-modules/vpc` module. Find how it calculates subnets for each availability zone and how it makes NAT gateways optional.

## 8. Static site in code (core)

Rebuild Week 7's S3 and CloudFront setup in Terraform as the `static_site` module: private bucket, Origin Access Control, cache behaviors by file type, the single-page app fallback, and outputs for the bucket name and distribution ID. Deploy the Week 7 app to it with your existing script. If the Week 7 resources still exist, destroy the hand-made version first.

## 9. Policy and cost checks (stretch)

Add `tflint` and a security scanner (Checkov or Trivy's config scanning) to a GitHub Actions workflow that runs `terraform plan` on pull requests. Add Infracost to show the monthly cost change in each pull request.

## 10. Import and drift (stretch)

Change a security group rule by hand in the console, then run `plan` and read how Terraform reports the drift. Then create a resource by hand and bring it under Terraform's management with an `import` block.

---

## Frontend side

None this week beyond deploying the Week 7 app through your static site module. The time goes into infrastructure.

## Real codebase task

Pick one: the `terraform-aws-modules/vpc` or `terraform-aws-modules/rds` modules, or the Terraform AWS provider.

1. Find how one feature you used is implemented (for the VPC module: how subnets are spread across availability zones).
2. Find an open issue with a clear reproduction, reproduce it with a minimal configuration, and write up the cause, as a comment or a pull request.

## Weekly threads

- **Tests:** `terraform validate`, `tflint` and a plan check in CI (stretch), plus a "destroy and recreate from zero" run that must succeed.
- **Numbers:** time to create and destroy the whole environment, and the estimated monthly cost of dev vs prod in `COST.md`.
- **Decision:** no NAT gateway and how private resources reach AWS, state layout per environment, RDS settings for dev vs prod.

## Done when you can

**Do:**

- [ ] Create the whole dev environment with one `apply`, use the app, and destroy it with one `destroy`
- [ ] Show remote state with locking working
- [ ] Connect to the server with Session Manager, with port 22 closed
- [ ] Show the database rejecting connections from anything but the app
- [ ] Show the prod plan and its estimated cost without applying it
- [ ] Show the architecture diagram matching the code

**Explain, out loud:**

- [ ] Regions vs availability zones, and why you spread across two
- [ ] An IAM role's trust policy vs its permissions policy
- [ ] What Terraform state is and why it must be remote and locked
- [ ] Public vs private subnets, and what a NAT gateway does and costs
- [ ] Security groups that reference each other vs IP ranges
- [ ] How you'd separate dev, staging and production

## Out of scope this week

Containers on ECS and load balancers (Week 11), Kubernetes, multi-account AWS Organizations setups beyond explaining them, AWS CDK and Pulumi (mention them in your decision about tooling, nothing more).

## Streams this week

Concept stream ideas, pick 2-3:

- Building an AWS environment from zero in Terraform, then destroying it in one command
- The AWS bill that surprises everyone: NAT gateways, public IPs, idle databases
- Why your database should never be on the internet: VPCs drawn and explained
- Reading a Terraform plan like a code review

Teaching approaches you could try: draw the network diagram first and build it piece by piece on screen; or show a scary plan (one that destroys a database) and walk through how to spot it.

Portfolio video candidate: "My whole AWS environment in Terraform: build it, use it, destroy it."

## Interview questions for the tutor to use

- What's the difference between an IAM user and an IAM role?
- Explain public and private subnets. How does a private instance reach the internet?
- Why would you use infrastructure as code instead of the console?
- What is Terraform state, and how do teams share it safely?
- How would you give an EC2 instance access to secrets without putting keys on it?
- What AWS costs can surprise you, and how do you control them?

## Design question

A startup is moving from "one AWS account where everyone clicks around" to a proper setup with dev, staging and production. Design it: accounts, networking, who can do what, how changes get applied (and reviewed), and how they'd notice a forgotten resource costing money.