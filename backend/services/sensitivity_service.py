from repositories.sensitivity_repository import SensitivityRepository
from models.sensitivity_model import SensitivityRule, MaskingStrategy
from typing import List, Dict, Any, Optional

class SensitivityService:
    def __init__(self, sensitivity_repo: SensitivityRepository):
        self.sensitivity_repo = sensitivity_repo

    async def get_applicable_rules(self, workspace_id: int, table_names: List[str]) -> Dict[str, List[SensitivityRule]]:
        """
        Returns a mapping of table_name -> list of sensitivity rules.
        Matches both schema-qualified (e.g. 'public.customers') and unqualified ('customers') names
        so schema-qualified LLM queries never bypass column-level PII masking.
        """
        rules_map: Dict[str, List[SensitivityRule]] = {}
        seen_lookup: set[str] = set()
        for table in table_names:
            candidates = [table]
            if "." in table:
                candidates.append(table.split(".")[-1])
            for candidate in candidates:
                if candidate in seen_lookup:
                    continue
                seen_lookup.add(candidate)
                rules = await self.sensitivity_repo.get_rules_for_table(workspace_id, candidate)
                if rules:
                    rules_map[candidate] = rules
        return rules_map

    def resolve_masking_requirement(
        self, 
        rules: List[SensitivityRule], 
        column_name: str, 
        user_role: str
    ) -> Optional[MaskingStrategy]:
        """
        Determines the masking strategy for a specific column and user role.
        """
        # Rules are ordered by priority (descending)
        for rule in rules:
            if rule.column_name == column_name:
                # If restricted_roles is defined, check if user's role is in it
                if not rule.restricted_roles or user_role in rule.restricted_roles:
                    return rule.masking_strategy
        
        # Default behavior: No masking if no rule matches
        return MaskingStrategy.NONE
