# Phase 3 console status

Phase 3 covers compute, containers, and infrastructure: 16 services built with [Cloudscape](https://cloudscape.design/) that follow the navigation, wording, and workflows of the real AWS Management Console. Features that need an API the local emulator doesn't implement stay visible but disabled, with the reason shown. The consoles send requests only to the local emulator configured for MyAWS. The emulator source is pinned at `c29ca200a147e8100a600a7aaaf26acf82d31158` in `aws-emulator`.

## Service consoles

| Service | Folder under `src/components/` | Console areas |
| --- | --- | --- |
| Amazon EBS | `ebs` | Data Lifecycle Manager policies, Recycle Bin retention rules and resources, EBS direct APIs (start snapshot, write blocks, list and compare blocks). Volumes and snapshots stay in the EC2 console. |
| Amazon EC2 Auto Scaling | `autoscaling` | Auto Scaling groups inside the EC2 console: create, group size, dynamic scaling policies, scheduled actions, instances (standby, detach), lifecycle hooks, warm pool, instance refresh, activity, tags |
| Application Auto Scaling | `applicationautoscaling` | Scalable targets by service namespace with scaling policies, scheduled actions, and activities; AWS Auto Scaling scaling plans |
| EC2 Image Builder | `imagebuilder` | Image pipelines (run, enable, disable), images and build versions, managed images, image recipes, components, workflows, infrastructure configurations |
| Amazon ECR | `ecr` | Private repositories (images, push commands, permissions, lifecycle policy, settings, tags), registry scanning, replication and permissions, pull through cache, creation templates, public repositories |
| Amazon ECS | `ecs` | Clusters (services, tasks, capacity providers, container instances, tags), service details (deployments, tasks, events, networking), task definitions and revisions, account settings |
| Amazon EKS | `eks` | Clusters (node groups, Fargate profiles, add-ons, access entries, Pod Identity, update history, tags), version upgrade, EKS Anywhere subscriptions |
| AWS App Runner | `apprunner` | Services (create, configure, activity, delete). Connections and configurations are disabled because the emulator stubs them. |
| AWS Batch | `batch` | Jobs by queue and status (submit, cancel, terminate, details), job queues, job definitions, compute environments, scheduling policies, consumable resources |
| AWS Elastic Beanstalk | `elasticbeanstalk` | Environments (events, health, configuration, resources, managed updates, deploy, restart, rebuild, swap), applications with versions and saved configurations, platforms |
| AWS Amplify | `amplify` | Apps with branches, deployments from Amazon S3, custom domains, environment variables, webhooks, backend environments |
| Amazon Lightsail | `lightsail` | Instances (firewall, snapshots, storage), containers, databases, static IPs, load balancers, DNS zones, disks, buckets, snapshots, SSH keys |
| AWS Outposts | `outposts` | Outposts (instance types, assets, capacity tasks), sites, orders, catalog |
| AWS Parallel Computing Service | `pcs` | Clusters with compute node groups and queues |
| Amazon Elastic VMware Service | `evs` | Environments (hosts, VLAN networks, connectors), create environment, VCF versions |
| AWS Launch Wizard | `launchwizard` | Workloads and deployment patterns, create deployment from the pattern's specifications, deployments with events |

## Region routing

The console stays in Asia Pacific (Thailand), `ap-southeast-7`. A few services run elsewhere in the emulator, as they would in AWS:

- **ECS and EVS** run in the EC2 Region (`ap-southeast-1` by default) so that they can find the VPCs, subnets, and security groups that the EC2 and VPC consoles create.
- **Lightsail** isn't offered in Thailand. It runs in Asia Pacific (Singapore), and its domain and distribution APIs run in `us-east-1`, as in AWS.
- **AWS PCS** responses carry epoch timestamps that the JavaScript SDK rejects. The API route rewrites them as RFC 3339 strings before the SDK reads them.

## Emulator operation inventory

Generated from the pinned emulator source with `scripts/generate-phase-3-operations.py`:

| Service | Models | Operations | Implemented | Stubs |
| --- | --- | ---: | ---: | ---: |
| AWS Amplify | `amplify`, `amplifybackend`, `amplifyuibuilder` | 96 | 76 | 20 |
| AWS App Runner | `apprunner` | 37 | 6 | 31 |
| Application Auto Scaling | `applicationautoscaling`, `autoscalingplans` | 20 | 20 | 0 |
| AWS Batch | `batch` | 48 | 48 | 0 |
| Amazon EBS | `dlm`, `ebs`, `rbin` | 24 | 24 | 0 |
| Amazon EC2 Auto Scaling | `autoscaling` | 68 | 62 | 6 |
| EC2 Image Builder | `imagebuilder` | 77 | 48 | 29 |
| Amazon ECR | `ecr`, `ecrpublic` | 81 | 81 | 0 |
| Amazon ECS | `ecs` | 88 | 77 | 11 |
| Amazon EKS | `eks`, `eksauth` | 71 | 71 | 0 |
| AWS Elastic Beanstalk | `elasticbeanstalk` | 47 | 47 | 0 |
| Amazon Elastic VMware Service | `evs` | 24 | 24 | 0 |
| AWS Launch Wizard | `launchwizard` | 15 | 15 | 0 |
| Amazon Lightsail | `lightsail` | 162 | 162 | 0 |
| AWS Outposts | `outposts` | 45 | 45 | 0 |
| AWS Parallel Computing Service | `pcs` | 19 | 18 | 1 |
| **Total** | | **922** | **824** | **98** |

## Emulator limits seen in the consoles

- App Runner implements only service create, describe, update, delete, and list operations; connections, VPC connectors, and auto scaling and observability configurations are stubs.
- Image Builder stubs container recipes, distribution settings, and lifecycle policies.
- EVS requires an AWS Business, Enterprise On-Ramp, or Enterprise Support plan, which the emulator can't grant through an API, so creating an environment returns that error.
- ECS gateways and EC2 Auto Scaling account settings and warm pool deletion are stubs.

## Verification record

- `npx tsc --noEmit` and ESLint pass for every console.
- Every console was opened in the browser against the local emulator, and its main workflows were run through the UI or the emulator API. Examples:
  - A lifecycle policy and a recycle bin rule, and an EBS direct API snapshot with a written block.
  - An Auto Scaling group with a policy, hook, warm pool, and capacity change.
  - A DynamoDB scalable target with a policy and scheduled action.
  - An Image Builder pipeline run, an ECR repository with a lifecycle policy, and an ECS service and task.
  - An EKS node group and add-on, an App Runner service update, and a Batch job that ran to completion.
  - An Elastic Beanstalk deploy, an Amplify deployment from S3, and a Lightsail instance with firewall rules and a snapshot.
  - An Outposts site, PCS node groups and queues, and a Launch Wizard deployment.
- No real AWS resources were created, changed, or deleted.
