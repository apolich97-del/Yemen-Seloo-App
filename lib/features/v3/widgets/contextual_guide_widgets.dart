import 'package:flutter/material.dart';
import '../services/contextual_guide_service.dart';

class RoleGuideBanner extends StatefulWidget {
  final String userRole;
  final bool isActiveUser;
  final String screenGuideKey;
  final ContextualGuideService guideService;
  final VoidCallback? onCoachModeChanged;

  const RoleGuideBanner({
    super.key,
    required this.userRole,
    this.isActiveUser = true,
    required this.screenGuideKey,
    required this.guideService,
    this.onCoachModeChanged,
  });

  @override
  State<RoleGuideBanner> createState() => _RoleGuideBannerState();
}

class _RoleGuideBannerState extends State<RoleGuideBanner> {
  @override
  Widget build(BuildContext context) {
    if (!widget.guideService
        .isStaffRole(widget.userRole, isActive: widget.isActiveUser)) {
      return const SizedBox.shrink(); // مخفي تماماً عن العملاء
    }

    final guide = widget.guideService.getGuideForAction(
      widget.userRole,
      widget.screenGuideKey,
      isActive: widget.isActiveUser,
    );
    if (guide == null) return const SizedBox.shrink();

    final coachOn = widget.guideService.coachModeEnabled;

    return Container(
      margin: const EdgeInsets.fromLTRB(12, 8, 12, 4),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: Colors.indigo.shade50,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: Colors.indigo.shade200),
      ),
      child: Row(
        children: [
          Icon(Icons.lightbulb_outline, color: Colors.indigo.shade700, size: 20),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              '${guide.title}: ${guide.whatItDoes}',
              style: TextStyle(fontSize: 12.5, color: Colors.indigo.shade900),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
          ),
          IconButton(
            tooltip: 'تفاصيل إرشاد هذه الشاشة',
            icon: Icon(
              Icons.help_outline,
              color: Colors.indigo.shade700,
              size: 20,
            ),
            onPressed: () => showActionGuideDialog(
              context: context,
              guide: guide,
              isConfirmFlow: false,
            ),
          ),
          Switch(
            value: coachOn,
            onChanged: (val) async {
              await widget.guideService.setCoachMode(val);
              if (mounted) {
                setState(() {});
                widget.onCoachModeChanged?.call();
              }
            },
          ),
        ],
      ),
    );
  }
}

class GuidedActionButton extends StatelessWidget {
  final String userRole;
  final bool isActiveUser;
  final String actionKey;
  final ContextualGuideService guideService;
  final VoidCallback? onConfirmedAction;
  final Widget child;

  const GuidedActionButton({
    super.key,
    required this.userRole,
    this.isActiveUser = true,
    required this.actionKey,
    required this.guideService,
    required this.onConfirmedAction,
    required this.child,
  });

  Future<void> _handlePress(BuildContext context) async {
    if (onConfirmedAction == null) return;

    final guide = guideService.getGuideForAction(
      userRole,
      actionKey,
      isActive: isActiveUser,
    );
    final shouldShowGuide = guide != null &&
        (guide.alwaysConfirm ||
            (guideService.coachModeEnabled &&
                !guideService.hasSeenAction(actionKey)));

    if (!shouldShowGuide) {
      onConfirmedAction!();
      return;
    }

    final proceed = await showActionGuideDialog(
      context: context,
      guide: guide,
      isConfirmFlow: true,
    );

    if (proceed == true) {
      await guideService.markActionSeen(actionKey);
      onConfirmedAction!();
    }
  }

  @override
  Widget build(BuildContext context) {
    final guide = guideService.getGuideForAction(
      userRole,
      actionKey,
      isActive: isActiveUser,
    );

    if (!guideService.isStaffRole(userRole, isActive: isActiveUser) ||
        guide == null) {
      return InkWell(
        onTap: onConfirmedAction,
        child: AbsorbPointer(
          absorbing: onConfirmedAction != null,
          child: child,
        ),
      );
    }

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Flexible(
          child: InkWell(
            onTap:
                onConfirmedAction == null ? null : () => _handlePress(context),
            child: AbsorbPointer(
              absorbing: onConfirmedAction != null,
              child: child,
            ),
          ),
        ),
        IconButton(
          visualDensity: VisualDensity.compact,
          tooltip: 'إرشاد هذا الخيار',
          icon:
              const Icon(Icons.help_outline, size: 18, color: Colors.blueGrey),
          onPressed: () => showActionGuideDialog(
            context: context,
            guide: guide,
            isConfirmFlow: false,
          ),
        ),
      ],
    );
  }
}

Future<bool?> showActionGuideDialog({
  required BuildContext context,
  required ActionGuideItem guide,
  required bool isConfirmFlow,
}) {
  return showModalBottomSheet<bool>(
    context: context,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
    ),
    builder: (ctx) => Directionality(
      textDirection: TextDirection.rtl,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.school, color: Colors.indigo),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    guide.title,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
              ],
            ),
            const Divider(),
            _GuideRow(
              icon: Icons.info_outline,
              color: Colors.blue,
              label: 'وظيفة الخيار',
              text: guide.whatItDoes,
            ),
            const SizedBox(height: 8),
            _GuideRow(
              icon: Icons.verified_outlined,
              color: Colors.green,
              label: 'تحقق قبل التنفيذ',
              text: guide.checkBeforeTap,
            ),
            const SizedBox(height: 8),
            _GuideRow(
              icon: Icons.warning_amber_rounded,
              color: Colors.deepOrange,
              label: 'تجنب هذا الخطأ',
              text: guide.commonMistake,
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => Navigator.pop(ctx, false),
                    child: Text(isConfirmFlow ? 'تراجع' : 'إغلاق'),
                  ),
                ),
                if (isConfirmFlow) ...[
                  const SizedBox(width: 10),
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: () => Navigator.pop(ctx, true),
                      icon: const Icon(Icons.check),
                      label: const Text('فهمت، نفّذ الآن'),
                    ),
                  ),
                ],
              ],
            ),
          ],
        ),
      ),
    ),
  );
}

class _GuideRow extends StatelessWidget {
  final IconData icon;
  final Color color;
  final String label;
  final String text;

  const _GuideRow({
    required this.icon,
    required this.color,
    required this.label,
    required this.text,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, color: color, size: 19),
        const SizedBox(width: 8),
        Expanded(
          child: RichText(
            text: TextSpan(
              style: const TextStyle(
                color: Colors.black87,
                fontSize: 13.5,
                height: 1.4,
              ),
              children: [
                TextSpan(
                  text: '$label: ',
                  style: TextStyle(fontWeight: FontWeight.bold, color: color),
                ),
                TextSpan(text: text),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
