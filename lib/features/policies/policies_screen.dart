import 'package:flutter/material.dart';

import '../../core/config/seloo_policies.dart';
import '../../core/theme/app_theme.dart';

/// شاشة سياسة يمن سيلو وميثاقها بالنص الكامل الحرفي.
class PoliciesScreen extends StatelessWidget {
  const PoliciesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final List<String> blocks = kYemenSelooFullPolicyText.split('\n\n');
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(
          title: const Text('سياسة يمن سيلو وميثاقها'),
          centerTitle: true,
        ),
        body: ListView.separated(
          padding: const EdgeInsets.all(16),
          itemCount: blocks.length,
          separatorBuilder: (_, __) => const SizedBox(height: 12),
          itemBuilder: (BuildContext context, int index) {
            final String block = blocks[index].trim();
            final List<String> lines = block.split('\n');
            final bool isHeaderBlock = index == 0;
            final bool isCharterBlock = block.startsWith('ميثاق يمن سيلو');
            if (isHeaderBlock) {
              return Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  color: AppColors.primary.withOpacity(0.08),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: AppColors.primary.withOpacity(0.25),
                  ),
                ),
                child: Column(
                  children: <Widget>[
                    const Icon(
                      Icons.verified_user_outlined,
                      size: 36,
                      color: AppColors.primary,
                    ),
                    const SizedBox(height: 10),
                    Text(
                      block,
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w900,
                        color: T.text,
                      ),
                    ),
                  ],
                ),
              );
            }
            return Container(
              padding: const EdgeInsets.all(15),
              decoration: BoxDecoration(
                color: isCharterBlock
                    ? const Color(0xFFEFF6FF)
                    : T.card,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: isCharterBlock
                      ? const Color(0xFF93C5FD)
                      : T.border,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    lines.first,
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w900,
                      color: isCharterBlock
                          ? const Color(0xFF1D4ED8)
                          : AppColors.primary,
                    ),
                  ),
                  if (lines.length > 1) ...<Widget>[
                    const SizedBox(height: 8),
                    SelectableText(
                      lines.sublist(1).join('\n'),
                      style: TextStyle(
                        fontSize: 13.5,
                        height: 1.75,
                        color: isCharterBlock
                            ? const Color(0xFF1E3A8A)
                            : T.text,
                      ),
                    ),
                  ],
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}
